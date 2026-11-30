import { buildEpub } from '../../src/epub/builder.ts';
import {
    chapterIndex,
    chapterResources,
    parseChapter,
    rewriteChapterLinks,
} from '../../src/epub/document.ts';
import { rewriteCss } from '../../src/epub/css.ts';
import { decodeContentShards, decodeStyleShard } from '../../src/weread/protocol.ts';
import { EPUB_SHARDS, CSS_SHARD } from './epub-shards.ts';

export async function buildFixture() {
    const parsed = parseChapter(
        decodeContentShards(...EPUB_SHARDS),
        'https://weread.qq.com/web/reader/fixture',
    );
    const serializer = new XMLSerializer();
    const chapters = [
        {
            ...parsed,
            title: 'Fixture',
            markup: serializer.serializeToString(parsed.body),
            anchors: new Set(Array.from(parsed.body.querySelectorAll('[id]'), (node) => node.id)),
        },
    ];
    const resolve = (value: string) =>
        value.includes('shared.png') ? '../images/shared.png' : undefined;
    const embeddedCss = chapterResources(parsed.body, parsed.embeddedCss, resolve, () => {});
    rewriteChapterLinks(parsed.body, 0, chapters, chapterIndex(chapters));
    const source = Array.from(parsed.body.childNodes, (node) =>
        serializer.serializeToString(node),
    ).join('');
    if (!source.includes('Illustration') || source.includes('<script'))
        throw new Error('Chapter sanitation failed');
    const css = rewriteCss(decodeStyleShard(CSS_SHARD), resolve, false, () => {});
    const png = Uint8Array.fromBase64(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfXcAAAAASUVORK5CYII=',
    );
    const epub = await buildEpub({
        title: 'Safari Fixture',
        language: 'en-US',
        chapters: [{ title: 'Fixture', source, embeddedCss, properties: parsed.properties }],
        stylesheets: [css],
        assets: [{ href: 'images/shared.png', mediaType: 'image/png', data: png }],
        now: Date.now(),
    });
    return new Uint8Array(await epub.arrayBuffer()).toBase64();
}
