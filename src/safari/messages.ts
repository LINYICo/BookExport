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
    release?: () => void;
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
        if (sessions.get(id) === session) {
            sessions.delete(id);
            clearTimeout(session.timer);
            session.controller.abort();
            delete session.data;
        }
        if (!session.fetching) {
            session.release?.();
            delete session.release;
        }
    }

    function next(id: string, session: Session, data: Uint8Array<ArrayBuffer>) {
        const { end, ...part } = encodeTransferChunk(data, session.offset);
        session.offset = end;
        if (end === data.length) close(id, session);
        return part;
    }

    return async (message: unknown, owner: string): Promise<unknown> => {
        if (
            !message ||
            typeof message !== 'object' ||
            !('id' in message) ||
            typeof message.id !== 'string' ||
            !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(message.id) ||
            !('action' in message)
        )
            return { status: 'policy' };
        const { id, action } = message;
        const existing = sessions.get(id);
        if (action === 'start') {
            const request = resourceRequest(message);
            if (!request || existing) return { status: 'policy' };
            const controller = new AbortController();
            const session: Session = {
                owner,
                controller,
                timer: setTimeout(() => close(id, session), sessionTimeout),
                offset: 0,
                fetching: true,
            };
            sessions.set(id, session);
            try {
                const release = await budget.acquire(request.limit, controller.signal);
                if (!release) return { status: 'limit' };
                session.release = release;
                controller.signal.throwIfAborted();
                const response = await fetchAsset(request.url, request.limit, controller.signal);
                if (controller.signal.aborted) return { status: 'cancelled' };
                if (response.status !== 'downloaded') return response;
                if (response.data.length > request.limit) return { status: 'limit' };
                const { data } = response;
                if (!data.length) return { status: 'downloaded', size: 0 };
                session.data = data;
                return { status: 'downloaded', size: data.length, ...next(id, session, data) };
            } catch {
                const status = controller.signal.aborted ? 'cancelled' : 'unavailable';
                close(id, session);
                return { status };
            } finally {
                session.fetching = false;
                if (!session.data) close(id, session);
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
        return next(id, existing, existing.data);
    };
}

export async function fetchResourceByMessage(
    send: (message: unknown) => Promise<unknown>,
    url: string,
    limit: number,
    signal: AbortSignal,
): Promise<ResourceResponse> {
    signal.throwIfAborted();
    if (!validResourceLimit(limit)) return { status: 'limit' };
    const id = crypto.randomUUID();
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), transferTimeout);
    const abort = AbortSignal.any([signal, timeout.signal]);
    const stopped = Promise.withResolvers<never>();
    const cancel = () => stopped.reject(abort.reason);
    abort.addEventListener('abort', cancel, { once: true });
    const receive = (action: 'start' | 'next', fields: object) =>
        Promise.race([send({ type: resourceMessage, id, action, ...fields }), stopped.promise]);
    let complete = false;
    try {
        const response = await receive('start', { url, limit });
        abort.throwIfAborted();
        const header = readTransferHeader(response, limit);
        if (!header) return { status: 'unavailable' };
        if (header.status !== 'downloaded') {
            complete = true;
            return header;
        }
        const data = header.data;
        let offset = 0;
        let part = response;
        while (offset < data.length) {
            const next = readTransferChunk(data, offset, part);
            if (next === undefined) return { status: 'unavailable' };
            offset = next;
            if (offset < data.length) {
                part = await receive('next', { offset });
                abort.throwIfAborted();
            }
        }
        abort.throwIfAborted();
        complete = true;
        return { status: 'downloaded', data };
    } catch {
        signal.throwIfAborted();
        return { status: timeout.signal.aborted ? 'timeout' : 'unavailable' };
    } finally {
        clearTimeout(timer);
        abort.removeEventListener('abort', cancel);
        if (!complete) {
            try {
                void send({ type: resourceMessage, id, action: 'cancel' }).catch(() => {});
            } catch {}
        }
    }
}
