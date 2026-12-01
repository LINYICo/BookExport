import assert from 'node:assert/strict';
import { test } from 'bun:test';
import { discoverResources } from '../../src/epub/prepare.ts';

test('resource discovery retains used references and deduplicates by kind', () => {
    const base = 'https://weread.qq.com/book/chapter.xhtml';
    const references = discoverResources(base, (resolve, use) => {
        const first = resolve('figure.png#one', 'image');
        const duplicate = resolve('figure.png#two', 'image');
        const otherKind = resolve('figure.png', 'font');
        assert.ok(first && otherKind);
        assert.equal(first, duplicate);
        assert.notEqual(first, otherKind);
        resolve('unused.png', 'image');
        resolve('https://example.com/blocked.png', 'image');
        use(first);
        use(first);
        use(otherKind);
    });
    assert.deepEqual(references, [
        { value: 'https://example.com/blocked.png', kind: 'image' },
        { value: 'https://weread.qq.com/book/figure.png', kind: 'image' },
        { value: 'https://weread.qq.com/book/figure.png', kind: 'font' },
    ]);
});
