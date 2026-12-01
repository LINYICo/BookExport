import {
    isResourceFailure,
    resourceRequest,
    validResourceLimit,
    type FetchAsset,
    type ResourceResponse,
} from '../resource.ts';
import { chunkSize, transferOverhead } from './transfer.ts';

export const resourceMessage = 'book-resource-message';
const deadlineMs = 35000;
const maxReserved = 128 * 1024 * 1024;

type Session = {
    owner: string;
    reservation: number;
    controller: AbortController;
    timer: ReturnType<typeof setTimeout>;
    data?: Uint8Array<ArrayBuffer>;
    offset: number;
};

export function createResourceMessages(fetchAsset: FetchAsset) {
    const sessions = new Map<string, Session>();
    let reserved = 0;

    function close(id: string, session: Session) {
        if (sessions.get(id) !== session) return;
        sessions.delete(id);
        reserved -= session.reservation;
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
            const reservation = request.limit * 2 + transferOverhead;
            if (reserved + reservation > maxReserved || sessions.size >= 32)
                return { status: 'limit' };
            const controller = new AbortController();
            const session: Session = {
                owner,
                reservation,
                controller,
                timer: setTimeout(() => close(id, session), deadlineMs),
                offset: 0,
            };
            sessions.set(id, session);
            reserved += reservation;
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
        const offset = existing.offset;
        const end = Math.min(offset + chunkSize, existing.data.length);
        const chunk = existing.data.subarray(offset, end).toBase64();
        existing.offset = end;
        if (end === existing.data.length) close(id, existing);
        return { offset, chunk };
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
    const timeout = AbortSignal.timeout(deadlineMs - 5000);
    const abort = AbortSignal.any([signal, timeout]);
    const stopped = Promise.withResolvers<never>();
    const cancel = () => stopped.reject(abort.reason);
    abort.addEventListener('abort', cancel, { once: true });
    const request = (action: string, fields: object = {}) =>
        Promise.race([send({ type: resourceMessage, id, action, ...fields }), stopped.promise]);
    let complete = false;
    try {
        const header = await request('start', { url, limit });
        if (!header || typeof header !== 'object' || !('status' in header))
            return { status: 'unavailable' };
        if (isResourceFailure(header.status)) {
            complete = true;
            return { status: header.status };
        }
        if (
            header.status !== 'downloaded' ||
            !('size' in header) ||
            typeof header.size !== 'number' ||
            !Number.isSafeInteger(header.size) ||
            header.size < 0 ||
            header.size > limit
        )
            return { status: 'unavailable' };
        const data = new Uint8Array(header.size);
        for (let offset = 0; offset < data.length;) {
            abort.throwIfAborted();
            const part = await request('next', { offset });
            const length = Math.min(chunkSize, data.length - offset);
            if (
                !part ||
                typeof part !== 'object' ||
                !('offset' in part) ||
                part.offset !== offset ||
                !('chunk' in part) ||
                typeof part.chunk !== 'string' ||
                part.chunk.length !== Math.ceil(length / 3) * 4
            )
                return { status: 'unavailable' };
            const { read, written } = data
                .subarray(offset, offset + length)
                .setFromBase64(part.chunk, { lastChunkHandling: 'strict' });
            if (read !== part.chunk.length || written !== length) return { status: 'unavailable' };
            offset += length;
        }
        abort.throwIfAborted();
        complete = true;
        return { status: 'downloaded', data };
    } catch {
        signal.throwIfAborted();
        return { status: timeout.aborted ? 'timeout' : 'unavailable' };
    } finally {
        abort.removeEventListener('abort', cancel);
        if (!complete) void send({ type: resourceMessage, id, action: 'cancel' }).catch(() => {});
    }
}
