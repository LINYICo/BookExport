import assert from 'node:assert/strict';
import { test } from 'bun:test';
import { createArchiveBuilder } from '../../src/epub/worker-client.ts';
import { isExtensionOrigin } from '../../src/epub/worker-protocol.ts';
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
