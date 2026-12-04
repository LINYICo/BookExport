import assert from 'node:assert/strict';
import { test } from 'bun:test';
import { writeOpfsArchive } from '../../src/epub/opfs.ts';
import { buildZip, type ZipEntry } from '../../src/epub/zip.ts';

function storage(onWrite: () => void = () => {}) {
    const parts: Uint8Array<ArrayBuffer>[] = [];
    const events: string[] = [];
    const root = {
        async getFileHandle() {
            events.push('create');
            return {
                async createWritable() {
                    return {
                        async write(part: Uint8Array<ArrayBuffer>) {
                            parts.push(part.slice());
                            onWrite();
                        },
                        async close() {
                            events.push('close');
                        },
                        async abort() {
                            events.push('abort');
                        },
                    };
                },
                async getFile() {
                    return new Blob(parts);
                },
            };
        },
        async removeEntry() {
            events.push('remove');
        },
    } as unknown as FileSystemDirectoryHandle;
    return { root, events };
}

const entry: ZipEntry = {
    name: 'mimetype',
    data: new TextEncoder().encode('application/epub+zip'),
    compress: false,
};

async function* entries() {
    yield await Promise.resolve(entry);
}

test('OPFS archive writes the same bytes as the Blob writer and removes temporary storage', async () => {
    const { root, events } = storage();
    const now = Date.now();
    const bytes = await writeOpfsArchive(root, entries(), now, new AbortController().signal);
    const expected = await buildZip([entry], now);
    assert.deepEqual(bytes, await expected.arrayBuffer());
    assert.deepEqual(events, ['create', 'close', 'remove']);
});

test('OPFS cancellation aborts the writer and removes temporary storage', async () => {
    const controller = new AbortController();
    const { root, events } = storage(() => controller.abort());
    await assert.rejects(writeOpfsArchive(root, entries(), Date.now(), controller.signal), {
        name: 'AbortError',
    });
    assert.deepEqual(events, ['create', 'abort', 'remove']);
});

test('OPFS does not create a file for an already cancelled export', async () => {
    const { root, events } = storage();
    await assert.rejects(writeOpfsArchive(root, entries(), Date.now(), AbortSignal.abort()), {
        name: 'AbortError',
    });
    assert.deepEqual(events, []);
});

test('OPFS reclaims abandoned archives without removing a concurrent export', async () => {
    const abandoned = 'bookexport-11111111-1111-1111-1111-111111111111.epub';
    const active = 'bookexport-22222222-2222-2222-2222-222222222222.epub';
    const unrelated = 'bookexport-not-an-archive.epub';
    const { root, events } = storage();
    const removed: string[] = [];
    root.values = async function* (): AsyncGenerator<FileSystemFileHandle, undefined> {
        await Promise.resolve();
        for (const name of [abandoned, active, unrelated])
            yield { kind: 'file', name } as FileSystemFileHandle;
        return undefined;
    };
    root.removeEntry = async (name) => {
        await Promise.resolve();
        removed.push(name);
    };
    const locks = {
        async request(name: string, options: LockOptions, callback: LockGrantedCallback<unknown>) {
            const lock =
                name === active && options.ifAvailable ? null : { name, mode: 'exclusive' };
            return callback(lock as Lock | null);
        },
    } as unknown as LockManager;
    await writeOpfsArchive(root, entries(), Date.now(), new AbortController().signal, locks);
    assert.equal(removed.length, 2);
    assert.equal(removed[0], abandoned);
    assert.match(removed[1] ?? '', /^bookexport-[\da-f-]{36}\.epub$/);
    assert.notEqual(removed[1], active);
    assert.deepEqual(events, ['create', 'close']);
});
