import type { Port } from './browser.ts';
import { createResourceMessages, fetchResourceByMessage, fetchTransfer } from './messages.ts';
import {
    downloadResource,
    resourceRequest,
    validResourceLimit,
    type FetchAsset,
    type ResourceResponse,
} from '../resource.ts';

import { chunkSize, sessionTimeout } from './transfer.ts';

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

export async function receiveResource(
    port: Port,
    url: string,
    limit: number,
    signal: AbortSignal,
    onTransportFailure?: () => void,
): Promise<ResourceResponse> {
    let pending: ReturnType<typeof Promise.withResolvers<unknown>> | undefined;
    let disconnected = false;

    function receive(message: unknown) {
        pending?.resolve(message);
        pending = undefined;
    }

    function unavailable() {
        disconnected = true;
        pending?.reject(new Error('Resource port disconnected.'));
        pending = undefined;
    }

    function request(message: unknown) {
        if (disconnected) return Promise.reject(new Error('Resource port disconnected.'));
        const reply = Promise.withResolvers<unknown>();
        pending = reply;
        try {
            port.postMessage(message);
        } catch (error) {
            pending = undefined;
            reply.reject(error);
        }
        return reply.promise;
    }

    port.onMessage.addListener(receive);
    port.onDisconnect.addListener(unavailable);
    try {
        return await fetchTransfer(
            (action, fields) => request(action === 'start' ? fields : 'next'),
            () => disconnect(port),
            url,
            limit,
            signal,
            onTransportFailure,
        );
    } finally {
        port.onMessage.removeListener(receive);
        port.onDisconnect.removeListener(unavailable);
        pending = undefined;
        disconnect(port);
    }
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
