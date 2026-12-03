import assert from 'node:assert/strict';
import { test } from 'bun:test';
import { buildZip, writeZip, type ZipEntry } from '../../src/epub/zip.ts';

test('streaming ZIP writer produces the same archive as the Blob adapter', async () => {
    const entries: ZipEntry[] = [
        {
            name: 'mimetype',
            data: new TextEncoder().encode('application/epub+zip'),
            compress: false,
        },
        { name: 'chapter.xhtml', data: new TextEncoder().encode('Chapter '.repeat(100)) },
    ];
    const now = Date.now();
    const parts: Uint8Array<ArrayBuffer>[] = [];
    await writeZip(entries, now, (part) => {
        parts.push(part);
    });
    const expected = await buildZip(entries, now);
    assert.deepEqual(
        new Uint8Array(await new Blob(parts).arrayBuffer()),
        new Uint8Array(await expected.arrayBuffer()),
    );
});
