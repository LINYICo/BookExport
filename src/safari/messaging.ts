import type { Port } from './browser.ts';
import { fetchResourceByMessage } from './messages.ts';
import { chunkSize } from './transfer.ts';
export { chunkSize, transferOverhead } from './transfer.ts';
import {
    downloadResource,
    isResourceFailure,
    resourceRequest,
    validResourceLimit,
    type FetchAsset,
    type ResourceResponse,
} from '../resource.ts';

export const resourcePort = 'book-resource';
const transferTimeout = 30000;

function disconnect(port: Port) {
    try {
        port.disconnect();
    } catch {}
}

export function serveResource(port: Port, fetchAsset: FetchAsset = downloadResource) {
    const controller = new AbortController();
    let started = false;
    let bytes: Uint8Array<ArrayBuffer> | undefined;
    let offset = 0;
    const deadline = setTimeout(close, transferTimeout + 5000);

    function stop() {
        if (controller.signal.aborted) return;
        clearTimeout(deadline);
        port.onMessage.removeListener(receive);
        port.onDisconnect.removeListener(stop);
        controller.abort();
        bytes = undefined;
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
        }
    }

    function receive(message: unknown) {
        if (!started) {
            started = true;
            void start(message);
            return;
        }
        if (message !== 'next' || !bytes) return;
        const end = Math.min(offset + chunkSize, bytes.length);
        const chunk = bytes.subarray(offset, end).toBase64();
        const position = offset;
        offset = end;
        if (offset === bytes.length) bytes = undefined;
        post({ offset: position, chunk });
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
            if (!message || typeof message !== 'object') return unavailable();
            if (!bytes) {
                if ('status' in message && isResourceFailure(message.status))
                    return finish({ status: message.status });
                if (
                    !('status' in message) ||
                    message.status !== 'downloaded' ||
                    !('size' in message) ||
                    typeof message.size !== 'number' ||
                    !Number.isSafeInteger(message.size) ||
                    message.size < 0 ||
                    message.size > limit
                )
                    return unavailable();
                bytes = new Uint8Array(message.size);
                if (!bytes.length) return finish({ status: 'downloaded', data: bytes });
            } else {
                const length = Math.min(chunkSize, bytes.length - offset);
                if (
                    !('offset' in message) ||
                    message.offset !== offset ||
                    !('chunk' in message) ||
                    typeof message.chunk !== 'string' ||
                    message.chunk.length !== Math.ceil(length / 3) * 4
                )
                    return unavailable();
                try {
                    const { read, written } = bytes
                        .subarray(offset, offset + length)
                        .setFromBase64(message.chunk, { lastChunkHandling: 'strict' });
                    if (read !== message.chunk.length || written !== length) return unavailable();
                } catch {
                    return unavailable();
                }
                offset += length;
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
