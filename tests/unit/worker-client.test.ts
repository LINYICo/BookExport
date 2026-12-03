import assert from 'node:assert/strict';
import { test } from 'bun:test';
import { createArchiveBuilder } from '../../src/epub/worker-client.ts';
import {
    isExtensionOrigin,
    readArchiveRequest,
    readArchiveResponse,
    type ArchiveRequest,
} from '../../src/epub/worker-protocol.ts';
import { buildZip } from '../../src/epub/zip.ts';

test('archive worker refuses website storage and preserves the Blob writer', async () => {
    assert.equal(isExtensionOrigin('https:'), false);
    assert.equal(isExtensionOrigin('safari-web-extension:'), true);
    const entries = () => [
        {
            name: 'mimetype',
            data: new TextEncoder().encode('application/epub+zip'),
            compress: false,
        },
    ];
    const now = Date.now();
    const archive = await createArchiveBuilder('https://weread.qq.com/archive-worker.js')(
        entries,
        now,
    );
    const expected = await buildZip(entries(), now);
    assert.deepEqual(
        new Uint8Array(await archive.arrayBuffer()),
        new Uint8Array(await expected.arrayBuffer()),
    );
});

test('archive builder disables a failed worker for the reader session', async () => {
    let attempts = 0;
    const builder = createArchiveBuilder(
        'safari-web-extension://bookexport/archive-worker.js',
        () => {
            attempts++;
            throw new Error('Worker unavailable');
        },
    );
    const entries = () => [
        { name: 'mimetype', data: new TextEncoder().encode('application/epub+zip') },
    ];
    await builder(entries, Date.now());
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
    onerror = null;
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
    terminate() {
        this.terminated = true;
    }
}

test('archive worker rejects completion before all entries and falls back', async () => {
    const worker = new MockWorker((message, sender) => {
        if (message.kind === 'start') sender.emit({ kind: 'done', bytes: new ArrayBuffer(22) });
        else if (message.kind === 'cancel') sender.emit({ kind: 'failed' });
    });
    const builder = createArchiveBuilder(
        'safari-web-extension://bookexport/archive-worker.js',
        () => worker as unknown as Worker,
    );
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
    const builder = createArchiveBuilder(
        'safari-web-extension://bookexport/archive-worker.js',
        () => worker as unknown as Worker,
    );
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
