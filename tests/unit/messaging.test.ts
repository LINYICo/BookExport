import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Port } from '../../src/safari/browser.ts';
import {
    chunkSize,
    receiveResource,
    resourcePort,
    serveResource,
} from '../../src/safari/messaging.ts';

function event<Args extends unknown[]>() {
    const listeners = new Set<(...args: Args) => void>();
    return {
        addListener: (listener: (...args: Args) => void) => listeners.add(listener),
        removeListener: (listener: (...args: Args) => void) => listeners.delete(listener),
        emit: (...args: Args) => {
            for (const listener of listeners) listener(...args);
        },
    };
}

function ports() {
    const first = event<[unknown]>();
    const second = event<[unknown]>();
    const disconnected = event<[]>();
    let closed = false;
    const disconnect = () => {
        if (closed) return;
        closed = true;
        disconnected.emit();
    };
    function port(input: typeof first, output: typeof first): Port {
        return {
            name: resourcePort,
            onMessage: input,
            onDisconnect: disconnected,
            disconnect,
            postMessage(message) {
                if (closed) throw new Error('Disconnected');
                const copy: unknown = JSON.parse(JSON.stringify(message));
                queueMicrotask(() => {
                    if (!closed) output.emit(copy);
                });
            },
        };
    }
    return [port(first, second), port(second, first)] as const;
}

const url = 'https://assets.weread.qq.com/fixture.png';

test('Safari JSON ports preserve bytes across chunk boundaries', async () => {
    const [client, server] = ports();
    const data = Uint8Array.from({ length: chunkSize * 2 + 7 }, (_, i) => i % 251);
    serveResource(server, async () => ({ status: 'downloaded', data }));
    assert.deepEqual(
        await receiveResource(client, url, data.length, new AbortController().signal),
        { status: 'downloaded', data },
    );
});

test('Safari JSON ports preserve resource failures', async () => {
    const [client, server] = ports();
    serveResource(server, async () => ({ status: 'policy' }));
    assert.deepEqual(await receiveResource(client, url, 100, new AbortController().signal), {
        status: 'policy',
    });
});

test('Safari JSON ports reject oversized responses', async () => {
    const [client, server] = ports();
    serveResource(server, async () => ({ status: 'downloaded', data: new Uint8Array(11) }));
    assert.deepEqual(await receiveResource(client, url, 10, new AbortController().signal), {
        status: 'limit',
    });
});

test('Safari JSON ports reject invalid chunks and disconnect', async () => {
    const [client, server] = ports();
    server.onMessage.addListener((message) => {
        if (message === 'next') server.postMessage({ chunk: '!!!!' });
        else server.postMessage({ status: 'downloaded', size: 3 });
    });
    assert.deepEqual(await receiveResource(client, url, 10, new AbortController().signal), {
        status: 'unavailable',
    });
});

test('Cancelling a Safari transfer aborts the background request', async () => {
    const [client, server] = ports();
    const controller = new AbortController();
    let backgroundSignal: AbortSignal | undefined;
    serveResource(server, async (_url, _limit, signal) => {
        backgroundSignal = signal;
        return new Promise((resolve) =>
            signal.addEventListener('abort', () => resolve({ status: 'cancelled' }), { once: true }),
        );
    });
    const pending = receiveResource(client, url, 10, controller.signal);
    await Promise.resolve();
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    assert.equal(backgroundSignal?.aborted, true);
});

test('A disconnected background port does not leave a pending transfer', async () => {
    const [client, server] = ports();
    serveResource(server, async () => ({ status: 'downloaded', data: new Uint8Array(10) }));
    const pending = receiveResource(client, url, 10, new AbortController().signal);
    server.disconnect();
    assert.deepEqual(await pending, { status: 'unavailable' });
});

test('Safari JSON ports reject a malformed size before allocating a buffer', async () => {
    const [client, server] = ports();
    server.onMessage.addListener(() => server.postMessage({ status: 'downloaded', size: 11 }));
    assert.deepEqual(await receiveResource(client, url, 10, new AbortController().signal), {
        status: 'unavailable',
    });
});

test('An already cancelled transfer closes its port without requesting a resource', async () => {
    const [client, server] = ports();
    let requested = false;
    server.onMessage.addListener(() => {
        requested = true;
    });
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(receiveResource(client, url, 10, controller.signal), {
        name: 'AbortError',
    });
    assert.equal(requested, false);
});
