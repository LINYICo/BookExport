import assert from 'node:assert/strict';
import { afterEach, jest, test } from 'bun:test';
import type { Port } from '../../src/safari/browser.ts';
import {
    createResourceFetcher,
    receiveResource,
    resourcePort,
    serveResource,
} from '../../src/safari/messaging.ts';
import { chunkSize } from '../../src/safari/transfer.ts';
import { createResourceMessages, resourceMessage } from '../../src/safari/messages.ts';

afterEach(() => {
    jest.useRealTimers();
});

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
const isNext = (message: unknown) =>
    !!message && typeof message === 'object' && 'action' in message && message.action === 'next';

function request(port: Port, limit: number, signal = new AbortController().signal) {
    return receiveResource(port, url, limit, signal);
}

function waitForCancellation(signal: AbortSignal) {
    return new Promise<{ status: 'cancelled' }>((resolve) => {
        signal.addEventListener('abort', () => resolve({ status: 'cancelled' }), { once: true });
    });
}

test('Safari JSON ports preserve bytes across chunk boundaries', async () => {
    const [client, server] = ports();
    const data = Uint8Array.from({ length: chunkSize * 2 + 7 }, (_, i) => i % 251);
    serveResource(server, async () => ({ status: 'downloaded', data }));
    const result = await request(client, data.length);
    assert.deepEqual(result, { status: 'downloaded', data });
});

test('Safari JSON ports preserve resource failures', async () => {
    const [client, server] = ports();
    serveResource(server, async () => ({ status: 'policy' }));
    assert.deepEqual(await request(client, 100), { status: 'policy' });
});

test('Safari JSON ports reject oversized responses', async () => {
    const [client, server] = ports();
    serveResource(server, async () => ({ status: 'downloaded', data: new Uint8Array(11) }));
    assert.deepEqual(await request(client, 10), { status: 'limit' });
});

test('Safari JSON ports reject invalid chunks and disconnect', async () => {
    const [client, server] = ports();
    server.onMessage.addListener((message) => {
        if (isNext(message)) server.postMessage({ offset: 0, chunk: '!!!!' });
        else server.postMessage({ status: 'downloaded', size: 3 });
    });
    assert.deepEqual(await request(client, 10), { status: 'unavailable' });
});

test('Cancelling a Safari transfer aborts the background request', async () => {
    const [client, server] = ports();
    const controller = new AbortController();
    let backgroundSignal: AbortSignal | undefined;
    serveResource(server, async (_url, _limit, signal) => {
        backgroundSignal = signal;
        return waitForCancellation(signal);
    });
    const pending = request(client, 10, controller.signal);
    await Promise.resolve();
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    assert.equal(backgroundSignal?.aborted, true);
});

test('A disconnected background port does not leave a pending transfer', async () => {
    const [client, server] = ports();
    serveResource(server, async () => ({ status: 'downloaded', data: new Uint8Array(10) }));
    const pending = request(client, 10);
    server.disconnect();
    assert.deepEqual(await pending, { status: 'unavailable' });
});

test('Safari JSON ports reject a malformed size before allocating a buffer', async () => {
    const [client, server] = ports();
    server.onMessage.addListener(() => server.postMessage({ status: 'downloaded', size: 11 }));
    assert.deepEqual(await request(client, 10), { status: 'unavailable' });
});

test('An already cancelled transfer closes its port', async () => {
    const [client, server] = ports();
    let requested = false;
    server.onMessage.addListener(() => {
        requested = true;
    });
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(request(client, 10, controller.signal), {
        name: 'AbortError',
    });
    assert.equal(requested, false);
});

test('Safari JSON ports reject repeated or out-of-order chunks', async () => {
    const [client, server] = ports();
    const data = new Uint8Array(chunkSize);
    server.onMessage.addListener((message) => {
        if (isNext(message)) server.postMessage({ offset: 0, chunk: data.toBase64() });
        else server.postMessage({ status: 'downloaded', size: chunkSize * 2 });
    });
    const result = await request(client, chunkSize * 2);
    assert.deepEqual(result, { status: 'unavailable' });
});

test('Cancelling between chunks stops further transfer', async () => {
    const [client, server] = ports();
    const controller = new AbortController();
    const data = new Uint8Array(chunkSize);
    let requests = 0;
    server.onMessage.addListener((message) => {
        if (!isNext(message)) {
            server.postMessage({ status: 'downloaded', size: chunkSize * 2 });
            return;
        }
        if (++requests === 1) server.postMessage({ offset: 0, chunk: data.toBase64() });
        else controller.abort();
    });
    await assert.rejects(request(client, chunkSize * 2, controller.signal), {
        name: 'AbortError',
    });
    assert.equal(requests, 2);
});

test('Stalled resource transfers time out and abort the background request', async () => {
    jest.useFakeTimers();
    const [client, server] = ports();
    let backgroundSignal: AbortSignal | undefined;
    serveResource(server, async (_url, _limit, signal) => {
        backgroundSignal = signal;
        return waitForCancellation(signal);
    });
    const pending = request(client, 100);
    await Promise.resolve();
    jest.advanceTimersByTime(30000);
    assert.deepEqual(await pending, { status: 'timeout' });
    assert.equal(backgroundSignal?.aborted, true);
});

test('Concurrent transfers are isolated on disconnection', async () => {
    const [clientA, serverA] = ports();
    const [clientB, serverB] = ports();
    const data = Uint8Array.from({ length: chunkSize + 1 }, (_, i) => i % 251);
    serveResource(serverA, async () => ({ status: 'downloaded', data }));
    serveResource(serverB, async () => ({ status: 'downloaded', data }));
    const signal = new AbortController().signal;
    const first = request(clientA, data.length, signal);
    const second = request(clientB, data.length, signal);
    serverA.disconnect();
    assert.deepEqual(await first, { status: 'unavailable' });
    assert.deepEqual(await second, { status: 'downloaded', data });
});

test('An empty response completes without requesting a chunk', async () => {
    const [client, server] = ports();
    serveResource(server, async () => ({ status: 'downloaded', data: new Uint8Array() }));
    const result = await request(client, 100);
    assert.deepEqual(result, { status: 'downloaded', data: new Uint8Array() });
});

test('A background transfer closes when its client stops requesting data', async () => {
    jest.useFakeTimers();
    const [client, server] = ports();
    let backgroundSignal: AbortSignal | undefined;
    serveResource(server, async (_url, _limit, signal) => {
        backgroundSignal = signal;
        return { status: 'downloaded', data: new Uint8Array(1) };
    });
    let closed = false;
    client.onDisconnect.addListener(() => {
        closed = true;
    });
    client.postMessage({
        type: resourceMessage,
        id: crypto.randomUUID(),
        action: 'start',
        url,
        limit: 10,
    });
    await Promise.resolve();
    await Promise.resolve();
    jest.advanceTimersByTime(35000);
    assert.equal(closed, true);
    assert.equal(backgroundSignal?.aborted, true);
});

test('Invalid resource limits close the port before a request is sent', async () => {
    for (const limit of [0, -1, NaN, 17 * 1024 * 1024]) {
        const [client, server] = ports();
        let requested = false;
        server.onMessage.addListener(() => {
            requested = true;
        });
        assert.deepEqual(await request(client, limit), { status: 'limit' });
        assert.equal(requested, false);
    }
});

test('Safari JSON ports preserve a server rate-limit response', async () => {
    const [client, server] = ports();
    serveResource(server, async () => ({ status: 'rate-limited' }));
    assert.deepEqual(await request(client, 100), { status: 'rate-limited' });
});

test('a failed port selects request reply for subsequent downloads', async () => {
    let connections = 0;
    let downloads = 0;
    const handle = createResourceMessages(async () => {
        downloads++;
        return { status: 'downloaded', data: new Uint8Array([1, 2, 3]) };
    });
    const fetchAsset = createResourceFetcher(
        () => {
            connections++;
            throw new Error('Port unavailable');
        },
        (message) => handle(message, 'reader'),
    );
    const signal = new AbortController().signal;
    for (let i = 0; i < 3; i++) {
        assert.deepEqual(await fetchAsset(url, 100, signal), {
            status: 'downloaded',
            data: new Uint8Array([1, 2, 3]),
        });
    }
    assert.equal(connections, 1);
    assert.equal(downloads, 3);
});

test('a disconnected port after its header recovers through request reply', async () => {
    const data = new Uint8Array([1, 2, 3]);
    const handle = createResourceMessages(async () => ({ status: 'downloaded', data }));
    let connections = 0;
    const fetchAsset = createResourceFetcher(
        () => {
            connections++;
            const [client, server] = ports();
            server.onMessage.addListener((message) => {
                if (isNext(message)) server.disconnect();
                else server.postMessage({ status: 'downloaded', size: data.length });
            });
            return client;
        },
        (message) => handle(message, 'reader'),
    );
    const signal = new AbortController().signal;
    assert.deepEqual(await fetchAsset(url, 100, signal), { status: 'downloaded', data });
    assert.deepEqual(await fetchAsset(url, 100, signal), { status: 'downloaded', data });
    assert.equal(connections, 1);
});

test('a server failure does not select the fallback transport', async () => {
    let connections = 0;
    const fetchAsset = createResourceFetcher(
        () => {
            connections++;
            const [client, server] = ports();
            serveResource(server, async () => ({ status: 'rate-limited' }));
            return client;
        },
        async () => {
            throw new Error('Unexpected fallback');
        },
    );
    const signal = new AbortController().signal;
    assert.deepEqual(await fetchAsset(url, 100, signal), { status: 'rate-limited' });
    assert.deepEqual(await fetchAsset(url, 100, signal), { status: 'rate-limited' });
    assert.equal(connections, 2);
});

test('a port rejects an attempt to switch resource session IDs', async () => {
    const [client, server] = ports();
    let signal: AbortSignal | undefined;
    serveResource(server, async (_url, _limit, current) => {
        signal = current;
        return { status: 'downloaded', data: new Uint8Array([1]) };
    });
    const reply = Promise.withResolvers<void>();
    const closed = Promise.withResolvers<void>();
    client.onMessage.addListener(() => reply.resolve());
    client.onDisconnect.addListener(() => closed.resolve());
    client.postMessage({ id: crypto.randomUUID(), action: 'start', url, limit: 10 });
    await reply.promise;
    client.postMessage({ id: crypto.randomUUID(), action: 'next', offset: 0 });
    await closed.promise;
    assert.equal(signal?.aborted, true);
});

test('a completed port cannot restart its resource session', async () => {
    const [client, server] = ports();
    let downloads = 0;
    serveResource(server, async () => {
        downloads++;
        return { status: 'downloaded', data: new Uint8Array() };
    });
    const id = crypto.randomUUID();
    const reply = Promise.withResolvers<void>();
    const closed = Promise.withResolvers<void>();
    client.onMessage.addListener(() => reply.resolve());
    client.onDisconnect.addListener(() => closed.resolve());
    const message = { id, action: 'start', url, limit: 10 };
    client.postMessage(message);
    await reply.promise;
    client.postMessage(message);
    await closed.promise;
    assert.equal(downloads, 1);
});
