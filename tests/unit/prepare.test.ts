import assert from 'node:assert/strict';
import { test } from 'bun:test';
import { createStylesheetCache, discoverResources } from '../../src/epub/prepare.ts';
import { chapterIndex, type ChapterDocument } from '../../src/epub/document.ts';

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

test('stylesheet cache retains nonadjacent styles and distinguishes document bases', () => {
    const cache = createStylesheetCache(2, 100);
    cache.set('a', 'base1', 0);
    cache.set('b', 'base1', 1);
    assert.equal(cache.get('a', 'base1'), 0);
    assert.equal(cache.get('a', 'base2'), undefined);
    cache.set('a', 'base2', 2);
    assert.equal(cache.get('b', 'base1'), undefined);
    assert.equal(cache.get('a', 'base1'), 0);
    cache.set('x'.repeat(101), 'base1', 3);
    assert.equal(cache.get('x'.repeat(101), 'base1'), undefined);
    cache.clear();
    assert.equal(cache.get('a', 'base1'), undefined);
});

test('stylesheet cache shares styles independent of their document base', () => {
    const cache = createStylesheetCache(3, 100);
    cache.set('body{color:red}', '', 0);
    assert.equal(cache.get('body{color:red}', 'https://weread.qq.com/book/a.xhtml'), 0);
    assert.equal(cache.get('body{color:red}', 'https://weread.qq.com/book/b.xhtml'), 0);
    assert.equal(cache.get('body{color:red}', 'x'.repeat(200)), 0);
    cache.set('body{background:url(a.png)}', 'base1', 1);
    assert.equal(cache.get('body{background:url(a.png)}', 'base2'), undefined);
});

test('chapter indexes retain archive aliases without duplicate targets', () => {
    const archive = 'https://bookexport.invalid/Text/chapter.xhtml';
    const canonical = 'https://res.weread.qq.com/chapter.xhtml';
    const chapter: ChapterDocument = {
        base: canonical,
        href: canonical + '#start',
        archiveHref: archive,
        title: 'Chapter',
        markup: '',
        anchors: new Set(['start']),
        properties: [],
        embeddedCss: '',
        language: undefined,
    };
    const duplicate = { ...chapter, href: archive, archiveHref: archive };
    const index = chapterIndex([chapter, duplicate]);
    assert.deepEqual(index.get(canonical), [0]);
    assert.deepEqual(index.get(archive), [0, 1]);
});
