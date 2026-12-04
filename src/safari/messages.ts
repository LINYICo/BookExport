import {
    resourceRequest,
    validResourceLimit,
    type FetchAsset,
    type ResourceResponse,
} from '../resource.ts';
import {
    encodeTransferChunk,
    readTransferChunk,
    readTransferHeader,
    sessionTimeout,
    transferTimeout,
} from './transfer.ts';

import { createTransferBudget, type TransferBudget } from './budget.ts';

export const resourceMessage = 'book-resource-message';

type Session = {
    owner: string;
    release: () => void;
    controller: AbortController;
    timer: ReturnType<typeof setTimeout>;
    data?: Uint8Array<ArrayBuffer>;
    offset: number;
    fetching: boolean;
};

export function createResourceMessages(
    fetchAsset: FetchAsset,
    budget: TransferBudget = createTransferBudget(),
) {
    const sessions = new Map<string, Session>();

    function close(id: string, session: Session) {
        if (sessions.get(id) !== session) return;
        sessions.delete(id);
        if (!session.fetching) session.release();
        clearTimeout(session.timer);
        session.controller.abort();
        delete session.data;
    }

    return async (message: unknown, owner: string): Promise<unknown> => {
        if (
            !message ||
            typeof message !== 'object' ||
            !('id' in message) ||
            typeof message.id !== 'string' ||
            !/^[\da-f-]{36}$/.test(message.id) ||
            !('action' in message)
        )
            return { status: 'policy' };
        const { id, action } = message;
        const existing = sessions.get(id);
        if (action === 'start') {
            const request = resourceRequest(message);
            if (!request || existing) return { status: 'policy' };
            const release = budget.reserve(request.limit);
            if (!release) return { status: 'limit' };
            const controller = new AbortController();
            const session: Session = {
                owner,
                release,
                controller,
                timer: setTimeout(() => close(id, session), sessionTimeout),
                offset: 0,
                fetching: true,
            };
            sessions.set(id, session);
            try {
                const response = await fetchAsset(request.url, request.limit, controller.signal);
                if (controller.signal.aborted) return { status: 'cancelled' };
                if (response.status !== 'downloaded') return response;
                if (response.data.length > request.limit) return { status: 'limit' };
                if (response.data.length) session.data = response.data;
                return { status: 'downloaded', size: response.data.length };
            } catch {
                return { status: 'unavailable' };
            } finally {
                session.fetching = false;
                if (!session.data) {
                    close(id, session);
                    session.release();
                }
            }
        }
        if (!existing || existing.owner !== owner) return { status: 'policy' };
        if (action === 'cancel') {
            close(id, existing);
            return { status: 'cancelled' };
        }
        if (
            action !== 'next' ||
            !existing.data ||
            !('offset' in message) ||
            message.offset !== existing.offset
        ) {
            close(id, existing);
            return { status: 'policy' };
        }
        const { end, ...part } = encodeTransferChunk(existing.data, existing.offset);
        existing.offset = end;
        if (end === existing.data.length) close(id, existing);
        return part;
    };
}

export async function fetchTransfer(
    request: (action: 'start' | 'next', fields: object) => Promise<unknown>,
    close: () => void,
    url: string,
    limit: number,
    signal: AbortSignal,
    onTransportFailure?: () => void,
): Promise<ResourceResponse> {
    signal.throwIfAborted();
    if (!validResourceLimit(limit)) return { status: 'limit' };
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), transferTimeout);
    const abort = AbortSignal.any([signal, timeout.signal]);
    const stopped = Promise.withResolvers<never>();
    const cancel = () => stopped.reject(abort.reason);
    abort.addEventListener('abort', cancel, { once: true });
    let transportFailed = false;
    const receive = async (action: 'start' | 'next', fields: object) => {
        try {
            return await Promise.race([request(action, fields), stopped.promise]);
        } catch (error) {
            transportFailed = true;
            throw error;
        }
    };
    let complete = false;
    try {
        const response = await receive('start', { url, limit });
        abort.throwIfAborted();
        const header = readTransferHeader(response, limit);
        if (header.status !== 'downloaded') {
            complete =
                !!response &&
                typeof response === 'object' &&
                'status' in response &&
                response.status === header.status;
            return header;
        }
        const data = header.data;
        for (let offset = 0; offset < data.length;) {
            abort.throwIfAborted();
            const next = readTransferChunk(data, offset, await receive('next', { offset }));
            if (next === undefined) return { status: 'unavailable' };
            offset = next;
        }
        abort.throwIfAborted();
        complete = true;
        return { status: 'downloaded', data };
    } catch {
        signal.throwIfAborted();
        if (transportFailed || timeout.signal.aborted) onTransportFailure?.();
        return { status: timeout.signal.aborted ? 'timeout' : 'unavailable' };
    } finally {
        clearTimeout(timer);
        abort.removeEventListener('abort', cancel);
        if (!complete) close();
    }
}

export function fetchResourceByMessage(
    send: (message: unknown) => Promise<unknown>,
    url: string,
    limit: number,
    signal: AbortSignal,
) {
    const id = crypto.randomUUID();
    return fetchTransfer(
        (action, fields) => send({ type: resourceMessage, id, action, ...fields }),
        () => {
            try {
                void send({ type: resourceMessage, id, action: 'cancel' }).catch(() => {});
            } catch {}
        },
        url,
        limit,
        signal,
    );
}
