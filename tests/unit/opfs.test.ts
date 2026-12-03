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
