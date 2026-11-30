import type { Port } from './browser.ts';
import {
    downloadResource,
    isResourceFailure,
    resourceRequest,
    type FetchAsset,
    type ResourceResponse,
} from '../resource.ts';

export const resourcePort = 'book-resource';
export const chunkSize = 256 * 1024;
const transferTimeout = 30000;

// Request one chunk at a time so neither process queues a complete Base64 copy.
export function serveResource(port: Port, fetchAsset: FetchAsset = downloadResource) {
    const controller = new AbortController();
    let started = false;
    let bytes: Uint8Array<ArrayBuffer> | undefined;
    let offset = 0;

    const deadline = setTimeout(() => {
        stop();
        port.disconnect();
    }, transferTimeout + 5000);

    function stop() {
        clearTimeout(deadline);
        port.onMessage.removeListener(receive);
        port.onDisconnect.removeListener(stop);
        controller.abort();
        bytes = undefined;
    }

    function post(message: unknown) {
        if (controller.signal.aborted) return;
        try {
            port.postMessage(message);
        } catch {
            stop();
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
            if (response.status === 'downloaded') {
                if (response.data.length > request.limit) {
                    post({ status: 'limit' });
                    return;
                }
                bytes = response.data;
                post({ status: 'downloaded', size: bytes.length });
            } else post(response);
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
        if (message !== 'next' || !bytes || offset >= bytes.length) return;
        const end = Math.min(offset + chunkSize, bytes.length);
        const chunk = bytes.subarray(offset, end).toBase64();
        offset = end;
        if (offset === bytes.length) bytes = undefined;
        post({ chunk });
    }

    port.onDisconnect.addListener(stop);
    port.onMessage.addListener(receive);
}

export async function receiveResource(
    port: Port,
    url: string,
    limit: number,
    signal: AbortSignal,
): Promise<ResourceResponse> {
    let cleanup = () => {};
    try {
        signal.throwIfAborted();
        return await new Promise<ResourceResponse>((resolve, reject) => {
            let bytes: Uint8Array<ArrayBuffer> | undefined;
            let offset = 0;
            const cancel = () => reject(signal.reason);
            const unavailable = () => resolve({ status: 'unavailable' });
            const timeout = setTimeout(() => resolve({ status: 'timeout' }), transferTimeout);

            function next() {
                try {
                    port.postMessage('next');
                } catch {
                    unavailable();
                }
            }

            function receive(message: unknown) {
                if (!message || typeof message !== 'object') return unavailable();
                if (!bytes) {
                    if ('status' in message && isResourceFailure(message.status))
                        return resolve({ status: message.status });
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
                    if (!bytes.length) return resolve({ status: 'downloaded', data: bytes });
                    return next();
                }
                const length = Math.min(chunkSize, bytes.length - offset);
                if (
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
                if (offset === bytes.length) resolve({ status: 'downloaded', data: bytes });
                else next();
            }

            cleanup = () => {
                clearTimeout(timeout);
                signal.removeEventListener('abort', cancel);
                port.onMessage.removeListener(receive);
                port.onDisconnect.removeListener(unavailable);
            };
            signal.addEventListener('abort', cancel, { once: true });
            port.onMessage.addListener(receive);
            port.onDisconnect.addListener(unavailable);
            try {
                port.postMessage({ url, limit });
            } catch {
                unavailable();
            }
        });
    } finally {
        cleanup();
        try {
            port.disconnect();
        } catch {
            // Safari may already have closed the port.
        }
    }
}

export const fetchResource: FetchAsset = (url, limit, signal) => {
    signal.throwIfAborted();
    return receiveResource(browser.runtime.connect({ name: resourcePort }), url, limit, signal);
};
