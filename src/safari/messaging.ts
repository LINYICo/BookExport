import type { Port } from './browser.ts';
import { createResourceMessages, fetchResourceByMessage } from './messages.ts';
import {
    downloadResource,
    resourceRequest,
    validResourceLimit,
    type FetchAsset,
    type ResourceResponse,
} from '../resource.ts';

import {
    chunkSize,
    readTransferChunk,
    readTransferHeader,
    sessionTimeout,
    transferTimeout,
} from './transfer.ts';

import { createTransferBudget, type TransferBudget } from './budget.ts';

export const resourcePort = 'book-resource';

function disconnect(port: Port) {
    try {
        port.disconnect();
    } catch {}
}

export function serveResource(
    port: Port,
    fetchAsset: FetchAsset = downloadResource,
    budget: TransferBudget = createTransferBudget(),
) {
    const handle = createResourceMessages(fetchAsset, budget);
    const id = crypto.randomUUID();
    let started = false;
    let closed = false;
    let busy = false;
    let offset = 0;
    const deadline = setTimeout(close, sessionTimeout);

    function stop() {
        if (closed) return;
        closed = true;
        clearTimeout(deadline);
        port.onMessage.removeListener(receive);
        port.onDisconnect.removeListener(stop);
        void handle({ id, action: 'cancel' }, id);
    }

    function close() {
        stop();
        disconnect(port);
    }

    async function reply(message: unknown) {
        busy = true;
        try {
            const response = await handle(message, id);
            if (!closed) port.postMessage(response);
        } catch {
            close();
        } finally {
            busy = false;
        }
    }

    function receive(message: unknown) {
        if (closed || busy) return;
        if (!started) {
            started = true;
            const request = resourceRequest(message);
            void reply({ ...request, id, action: 'start' });
        } else if (message === 'next') {
            void reply({ id, action: 'next', offset });
            offset += chunkSize;
        }
    }

    port.onDisconnect.addListener(stop);
    port.onMessage.addListener(receive);
}

export function receiveResource(
    port: Port,
    url: string,
    limit: number,
    signal: AbortSignal,
    onTransportFailure?: () => void,
): Promise<ResourceResponse> {
    return new Promise((resolve, reject) => {
        let bytes: Uint8Array<ArrayBuffer> | undefined;
        let offset = 0;
        let settled = false;
        const timeout = setTimeout(() => {
            if (!settled) onTransportFailure?.();
            finish({ status: 'timeout' });
        }, transferTimeout);

        function cleanup() {
            if (settled) return false;
            settled = true;
            clearTimeout(timeout);
            signal.removeEventListener('abort', cancel);
            port.onMessage.removeListener(receive);
            port.onDisconnect.removeListener(unavailable);
            bytes = undefined;
            disconnect(port);
            return true;
        }

        function finish(result: ResourceResponse) {
            if (cleanup()) resolve(result);
        }

        function cancel() {
            if (cleanup()) reject(signal.reason);
        }

        function unavailable() {
            if (!settled) onTransportFailure?.();
            finish({ status: 'unavailable' });
        }

        function post(message: unknown) {
            try {
                port.postMessage(message);
            } catch {
                unavailable();
            }
        }

        function receive(message: unknown) {
            if (settled) return;
            if (!bytes) {
                const header = readTransferHeader(message, limit);
                if (header.status !== 'downloaded' || !header.data.length) return finish(header);
                bytes = header.data;
            } else {
                const next = readTransferChunk(bytes, offset, message);
                if (next === undefined) return finish({ status: 'unavailable' });
                offset = next;
                if (offset === bytes.length) return finish({ status: 'downloaded', data: bytes });
            }
            post('next');
        }

        port.onMessage.addListener(receive);
        port.onDisconnect.addListener(unavailable);
        signal.addEventListener('abort', cancel, { once: true });
        if (signal.aborted) cancel();
        else if (!validResourceLimit(limit)) finish({ status: 'limit' });
        else post({ url, limit });
    });
}

export function createResourceFetcher(
    connect: () => Port = () => browser.runtime.connect({ name: resourcePort }),
    send: (message: unknown) => Promise<unknown> = (message) =>
        browser.runtime.sendMessage(message),
): FetchAsset {
    let useMessages = false;
    return async (url, limit, signal) => {
        signal.throwIfAborted();
        if (!validResourceLimit(limit)) return { status: 'limit' };
        if (!useMessages) {
            let failed = false;
            let port: Port | undefined;
            try {
                port = connect();
            } catch {
                failed = true;
            }
            if (port) {
                const result = await receiveResource(port, url, limit, signal, () => {
                    failed = true;
                });
                if (!failed) return result;
            }
            signal.throwIfAborted();
            useMessages = true;
        }
        return fetchResourceByMessage(send, url, limit, signal);
    };
}
