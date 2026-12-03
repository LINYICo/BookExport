import type { Port } from './browser.ts';
import { fetchResourceByMessage } from './messages.ts';
import {
    downloadResource,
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
    const controller = new AbortController();
    let started = false;
    let fetching = false;
    let release: (() => void) | undefined;
    let bytes: Uint8Array<ArrayBuffer> | undefined;
    let offset = 0;
    const deadline = setTimeout(close, sessionTimeout);

    function stop() {
        if (controller.signal.aborted) return;
        clearTimeout(deadline);
        port.onMessage.removeListener(receive);
        port.onDisconnect.removeListener(stop);
        controller.abort();
        bytes = undefined;
        if (!fetching) {
            release?.();
            release = undefined;
        }
    }

    function close() {
        stop();
        disconnect(port);
    }

    function post(message: unknown) {
        if (controller.signal.aborted) return;
        try {
            port.postMessage(message);
        } catch {
            close();
        }
    }

    async function start(message: unknown) {
        const request = resourceRequest(message);
        if (!request) {
            post({ status: 'policy' });
            return;
        }
        release = budget.reserve(request.limit);
        if (!release) {
            post({ status: 'limit' });
            return;
        }
        fetching = true;
        try {
            const response = await fetchAsset(request.url, request.limit, controller.signal);
            if (controller.signal.aborted) return;
            if (response.status !== 'downloaded') post(response);
            else if (response.data.length > request.limit) post({ status: 'limit' });
            else {
                if (response.data.length) bytes = response.data;
                post({ status: 'downloaded', size: response.data.length });
            }
        } catch {
            post({ status: 'unavailable' });
        } finally {
            fetching = false;
            if (!bytes) {
                release?.();
                release = undefined;
            }
        }
    }

    function receive(message: unknown) {
        if (!started) {
            started = true;
            void start(message);
            return;
        }
        if (message !== 'next' || !bytes) return;
        const { end, ...part } = encodeTransferChunk(bytes, offset);
        offset = end;
        if (offset === bytes.length) {
            bytes = undefined;
            release?.();
            release = undefined;
        }
        post(part);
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
        let received = false;
        const timeout = setTimeout(() => {
            if (!received) onTransportFailure?.();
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
            if (!received && !settled) onTransportFailure?.();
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
            received = true;
            if (!bytes) {
                const header = readTransferHeader(message, limit);
                if (header.status !== 'downloaded' || !header.data.length) return finish(header);
                bytes = header.data;
            } else {
                const next = readTransferChunk(bytes, offset, message);
                if (next === undefined) return unavailable();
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
