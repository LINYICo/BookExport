import assert from 'node:assert/strict';
import { test } from 'bun:test';
import { createArchiveBuilder, type ArchiveConnection } from '../../src/epub/worker-client.ts';
import {
    isExtensionOrigin,
    readArchiveRequest,
    readArchiveResponse,
    serveArchive,
    type ArchiveRequest,
} from '../../src/epub/worker-protocol.ts';
import { buildZip } from '../../src/epub/zip.ts';

test('archive worker refuses website storage', () => {
    assert.equal(isExtensionOrigin('https:'), false);
    assert.equal(isExtensionOrigin('safari-web-extension:'), true);
});

test('archive builder disables a failed worker for the reader session', async () => {
    let attempts = 0;
    const builder = createArchiveBuilder(() => {
        attempts++;
        throw new Error('Worker unavailable');
    });
    const entries = () => [
        { name: 'mimetype', data: new TextEncoder().encode('application/epub+zip') },
    ];
    const now = Date.now();
    const archive = await builder(entries, now);
    const expected = await buildZip(entries(), now);
    assert.deepEqual(await archive.arrayBuffer(), await expected.arrayBuffer());
    await builder(entries, Date.now());
    assert.equal(attempts, 1);
});

test('archive protocol rejects malformed requests and responses', () => {
    for (const value of [null, {}, { kind: 'start', now: NaN }, { kind: 'entry', entry: {} }]) {
        assert.equal(readArchiveRequest(value), undefined);
    }
    assert.equal(readArchiveResponse({ kind: 'done', bytes: new ArrayBuffer(1) }), undefined);
    assert.equal(readArchiveResponse({ kind: 'done', bytes: 'invalid' }), undefined);
    assert.deepEqual(readArchiveRequest({ kind: 'end' }), { kind: 'end' });
    assert.deepEqual(readArchiveResponse({ kind: 'next' }), { kind: 'next' });
});

class MockWorker {
    onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
    onmessageerror = null;
    terminated = false;
    private readonly handle: (message: ArchiveRequest, worker: MockWorker) => void;

    constructor(handle: (message: ArchiveRequest, worker: MockWorker) => void) {
        this.handle = handle;
    }
    postMessage(message: ArchiveRequest) {
        queueMicrotask(() => this.handle(message, this));
    }
    emit(data: unknown) {
        this.onmessage?.(new MessageEvent('message', { data }));
    }
    connect(): ArchiveConnection {
        return {
            port: this,
            close: () => {
                this.terminated = true;
            },
        };
    }
}

test('archive worker rejects completion before all entries and falls back', async () => {
    const worker = new MockWorker((message, sender) => {
        if (message.kind === 'start') sender.emit({ kind: 'done', bytes: new ArrayBuffer(22) });
        else if (message.kind === 'cancel') sender.emit({ kind: 'failed' });
    });
    const builder = createArchiveBuilder(() => worker.connect());
    const entries = () => [{ name: 'chapter.xhtml', data: new Uint8Array([1]) }];
    const now = Date.now();
    const archive = await builder(entries, now);
    const expected = await buildZip(entries(), now);
    assert.deepEqual(await archive.arrayBuffer(), await expected.arrayBuffer());
    assert.equal(worker.terminated, true);
});

test('archive cancellation rejects a late successful response without fallback', async () => {
    const controller = new AbortController();
    let iterators = 0;
    const worker = new MockWorker((message, sender) => {
        if (message.kind === 'start') sender.emit({ kind: 'next' });
        else if (message.kind === 'end') controller.abort();
        else if (message.kind === 'cancel')
            sender.emit({ kind: 'done', bytes: new ArrayBuffer(22) });
    });
    const builder = createArchiveBuilder(() => worker.connect());
    await assert.rejects(
        builder(
            () => {
                iterators++;
                return [];
            },
            Date.now(),
            controller.signal,
        ),
        { name: 'AbortError' },
    );
    assert.equal(iterators, 1);
    assert.equal(worker.terminated, true);
});

test('archive session accepts ordered entries and closes its channel', async () => {
    const { port1, port2 } = new MessageChannel();
    const finished = Promise.withResolvers<void>();
    const entries: string[] = [];
    const received: unknown[] = [];
    port1.onmessage = ({ data }: MessageEvent<unknown>) => {
        received.push(data);
        if (data === 'ready') port1.postMessage({ kind: 'start', now: 1 });
        else if (readArchiveResponse(data)?.kind === 'next') {
            if (!entries.length)
                port1.postMessage({
                    kind: 'entry',
                    entry: { name: 'mimetype', data: new Uint8Array([1]) },
                });
            else port1.postMessage({ kind: 'end' });
        } else finished.resolve();
    };
    let closed = false;
    try {
        serveArchive(
            port2,
            async (source, now, signal) => {
                assert.equal(now, 1);
                for await (const entry of source) entries.push(entry.name);
                signal.throwIfAborted();
                return new ArrayBuffer(22);
            },
            () => {
                closed = true;
            },
        );
        await finished.promise;
        assert.deepEqual(entries, ['mimetype']);
        assert.deepEqual(received, [
            'ready',
            { kind: 'next' },
            { kind: 'next' },
            { kind: 'done', bytes: new ArrayBuffer(22) },
        ]);
        assert.equal(closed, true);
    } finally {
        port1.close();
        port2.close();
    }
});

test('archive session cancels on an entry sent before a request', async () => {
    const { port1, port2 } = new MessageChannel();
    const closed = Promise.withResolvers<void>();
    try {
        serveArchive(
            port2,
            async () => {
                throw new Error('Unexpected archive start.');
            },
            () => closed.resolve(),
        );
        port1.postMessage({ kind: 'entry', entry: { name: 'x', data: new Uint8Array() } });
        await closed.promise;
    } finally {
        port1.close();
        port2.close();
    }
});
