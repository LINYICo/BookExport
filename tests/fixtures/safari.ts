import { buildEpub } from '../../src/epub/builder.ts';
import { chapterIndex, chapterResources, parseChapter } from '../../src/epub/document.ts';
import { prepareChapter } from '../../src/epub/prepare.ts';
import { rewriteCss } from '../../src/epub/css.ts';
import { resourceURL } from '../../src/resource.ts';
import { createDownloadPanel } from '../../src/ui/panel.ts';
import { decodeContentShards, decodeStyleShard } from '../../src/weread/protocol.ts';
import { EPUB_SHARDS, CSS_SHARD } from './epub-shards.ts';

function check(condition: unknown, message: string) {
    if (!condition) throw new Error(message);
}

function testDownloadPanel() {
    const attachShadow = Object.getOwnPropertyDescriptor(Element.prototype, 'attachShadow');
    if (!attachShadow || typeof attachShadow.value !== 'function')
        throw new Error('Missing attachShadow method');
    const original = attachShadow.value as (this: Element, init: ShadowRootInit) => ShadowRoot;
    let shadow: ShadowRoot | undefined;
    let panel: ReturnType<typeof createDownloadPanel>;
    let downloads = 0;
    Element.prototype.attachShadow = function (init) {
        const root = original.call(this, init);
        shadow = root;
        return root;
    };
    try {
        panel = createDownloadPanel(() => downloads++);
    } finally {
        Object.defineProperty(Element.prototype, 'attachShadow', attachShadow);
    }

    if (!shadow) throw new Error('Download panel has no shadow root');
    const { host } = shadow;
    const dialog = shadow.querySelector('main');
    const button = shadow.querySelector<HTMLButtonElement>('.download-button');
    const status = shadow.querySelector<HTMLElement>('#status');
    const progress = shadow.querySelector('progress');
    if (!dialog || !button || !status || !progress) throw new Error('Panel controls are missing');
    const view = { available: true, bookTitle: 'Safari Fixture' };
    try {
        check(host.shadowRoot === null, 'The download panel must use a closed shadow root');
        check(!host.isConnected && !panel.isOpen(), 'The unused panel must remain detached');
        panel.open(view);
        check(panel.isOpen() && dialog.matches(':popover-open'), 'Native popover did not open');
        check(getComputedStyle(dialog).display === 'flex', 'Popover styles were not applied');
        check(!button.disabled && progress.hidden, 'Incorrect idle controls');
        check(shadow.querySelector('.ebook')?.textContent === 'EPUB', 'Book preview is missing');
        let leakedClick = false;
        const pageClick = () => {
            leakedClick = true;
        };
        document.addEventListener('click', pageClick);
        try {
            button.click();
            check(downloads === 1, 'Download button did not trigger its callback');
            check(!leakedClick, 'Panel click reached the reader');
        } finally {
            document.removeEventListener('click', pageClick);
        }
        panel.render({
            ...view,
            stage: 'preparing',
            running: true,
            message: 'Preparing download',
        });
        check(
            !progress.hidden && !progress.hasAttribute('value'),
            'Expected indeterminate progress',
        );
        panel.render({ ...view, stage: 'chapters', running: true, done: 2, total: 5 });
        check(progress.value === 2 && progress.max === 5, 'Incorrect chapter progress');
        check(status.textContent === '2 of 5 chapters', 'Chapter status is missing');
        button.focus();
        panel.render({ ...view, stage: 'cancelling', running: true, disabled: true });
        check(
            shadow.activeElement?.classList.contains('close'),
            'Cancellation lost keyboard focus',
        );
        check(button.disabled && !progress.hasAttribute('value'), 'Incorrect cancellation state');
        panel.render({ ...view, stage: 'failed', message: 'Retry this download' });
        check(!button.disabled && button.textContent === 'Retry download', 'Retry is unavailable');
        panel.close();
        panel.open({
            ...view,
            stage: 'completed',
            total: 5,
            message: 'EPUB sent to downloads',
        });
        check(
            button.textContent === 'Download again' && progress.value === 5,
            'Completion was lost',
        );
        panel.close();
        host.remove();
        panel.open(view);
        check(panel.isOpen() && host.isConnected, 'Detached panel could not reopen');
    } finally {
        panel.close();
        host.remove();
    }
}

export async function buildFixture() {
    testDownloadPanel();
    const readerUrl = 'https://weread.qq.com/web/reader/fixture';
    const parsed = parseChapter(
        decodeContentShards(...EPUB_SHARDS).replace(/<link rel="canonical"[^>]*\/>/, ''),
        readerUrl,
        undefined,
        'Text/first.xhtml',
    );
    const next = parseChapter(
        '<html xmlns="http://www.w3.org/1999/xhtml"><body><title>Reader metadata</title><p id="chapter-start">Second chapter.</p><img src="../images/shared.png" alt="" active="true"/><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title>Figure title</title><circle cx="5" cy="5" r="4"/></svg></body></html>',
        readerUrl,
        undefined,
        'Text/second.xhtml',
    );
    check(
        !resourceURL('../Images/figure.png', parsed.base) &&
            resourceURL('//res.weread.qq.com/wrepub/figure', parsed.base),
        'Archive paths must not become reader requests, and direct image URLs must remain valid',
    );
    const serializer = new XMLSerializer();
    const chapters = [
        {
            ...parsed,
            title: 'Fixture',
            markup: serializer.serializeToString(parsed.body),
            anchors: new Set(Array.from(parsed.body.querySelectorAll('[id]'), (node) => node.id)),
        },
        {
            ...next,
            title: 'Second chapter',
            markup: serializer.serializeToString(next.body),
            anchors: new Set(['chapter-start']),
        },
    ];
    const resolve = (value: string) =>
        value.includes('shared.png') ? '../images/shared.png' : undefined;
    const documents = chapterIndex(chapters);
    const prepared = chapters.map((chapter, index) =>
        prepareChapter({
            parser: new DOMParser(),
            serializer,
            chapter,
            index,
            chapters,
            documents,
            resolve,
            use: () => {},
        }),
    );
    const { source } = prepared[0]!;
    check(
        next.body.querySelectorAll('title').length === 1 &&
            next.body.querySelector('svg title')?.textContent === 'Figure title' &&
            !next.body.querySelector('img')?.hasAttribute('active'),
        'Chapter sanitation must remove reader metadata and preserve the SVG title',
    );
    if (!source.includes('Illustration') || source.includes('<script'))
        throw new Error('Chapter sanitation failed');
    check(
        source.includes('href="chapter_0002.xhtml#chapter-start"'),
        'The cross-chapter link must point to the packaged chapter',
    );
    const css = rewriteCss(decodeStyleShard(CSS_SHARD), resolve, false, () => {});
    const ordinary = rewriteCss('color: red; margin: 1em;', resolve, true, () => {});
    const declaration = document.createElement('span').style;
    declaration.cssText = ordinary;
    if (declaration.color !== 'red' || declaration.margin !== '1em')
        throw new Error('Ordinary CSS declarations were not preserved');
    const clean = parseChapter(
        '<html xmlns="http://www.w3.org/1999/xhtml"><body><p style="">Text</p></body></html>',
        'https://weread.qq.com/web/reader/fixture',
    );
    chapterResources(clean.body, clean.embeddedCss, resolve, () => {});
    check(clean.body.querySelector('p')?.getAttribute('style') === '', 'Empty style changed');
    const legacy = parseChapter(
        '<html><body><p>Legacy chapter</p><p>Second paragraph</p></body></html>',
        'https://weread.qq.com/web/reader/fixture',
    );
    check(legacy.body.children.length === 2, 'HTML fallback lost chapter nodes');
    const based = parseChapter(
        '<html xmlns="http://www.w3.org/1999/xhtml" xml:base="/book/"><body xml:base="chapter/"><img src="image.png"/></body></html>',
        'https://weread.qq.com/web/reader/fixture',
    );
    check(based.base === 'https://weread.qq.com/book/chapter/', 'Nested XML base was lost');
    const deferred = parseChapter(
        '<html xmlns="http://www.w3.org/1999/xhtml"><body><img src="../Images/figure.jpg" data-src="//res.weread.qq.com/wrepub/figure"/><img src="local.png" data-src="https://elsewhere.test/figure"/><img src="https://res.weread.qq.com/wrepub/real?a=1&amp;b=2" data-src="https://res.weread.qq.com/wrepub/other"/></body></html>',
        'https://weread.qq.com/web/reader/fixture',
    );
    const images = deferred.body.querySelectorAll('img');
    check(
        images[0]?.getAttribute('src') === 'https://res.weread.qq.com/wrepub/figure' &&
            !images[0].hasAttribute('data-src'),
        'The verified WeRead image URL must replace the relative placeholder',
    );
    check(
        images[1]?.getAttribute('src') === 'local.png',
        'An unsupported deferred image URL must not replace the original source',
    );
    check(
        images[2]?.getAttribute('src') === 'https://res.weread.qq.com/wrepub/real?a=1&b=2',
        'An existing CDN source must take precedence over a different deferred image',
    );
    const relativeDeferred = parseChapter(
        '<html xmlns="http://www.w3.org/1999/xhtml"><head><link rel="canonical" href="https://res.weread.qq.com/books/Text/chapter.xhtml"/></head><body><img data-src="../Images/figure.png?token=fixture"/></body></html>',
        readerUrl,
        'Text/chapter.xhtml',
    );
    const relativeImage = relativeDeferred.body.querySelector('img');
    check(
        relativeDeferred.base === 'https://res.weread.qq.com/books/Text/chapter.xhtml' &&
            relativeImage?.getAttribute('src') ===
                'https://res.weread.qq.com/books/Images/figure.png?token=fixture' &&
            !relativeImage.hasAttribute('data-src'),
        'A relative catalog path must preserve the canonical CDN base and deferred image',
    );
    const archiveChapter = parseChapter(
        '<html xmlns="http://www.w3.org/1999/xhtml"><body><img src="../Images/figure.png"/></body></html>',
        readerUrl,
        'Text/chapter.xhtml',
    );
    check(
        archiveChapter.base === 'https://bookexport.invalid/Text/chapter.xhtml' &&
            !resourceURL('../Images/figure.png', archiveChapter.base),
        'A relative catalog path must not generate a reader resource request',
    );
    const responsive = parseChapter(
        '<html xmlns="http://www.w3.org/1999/xhtml"><body><img data-srcset="https://example.com/blocked.png 1x, https://res.weread.qq.com/figure.png 2x"/></body></html>',
        readerUrl,
    ).body.querySelector('img');
    check(
        responsive?.getAttribute('src') === 'https://res.weread.qq.com/figure.png' &&
            !responsive.hasAttribute('data-srcset'),
        'Responsive illustrations must retain an approved candidate and remove source sets',
    );
    const picture = parseChapter(
        '<html xmlns="http://www.w3.org/1999/xhtml"><body><picture><source srcset="https://example.com/blocked.png"/><source data-srcset="https://res.weread.qq.com/figure.png 2x"/><img src="data:image/png;base64,AAAA" alt="Figure"/></picture></body></html>',
        readerUrl,
    ).body;
    check(
        picture.querySelector('img')?.getAttribute('src') ===
            'https://res.weread.qq.com/figure.png' && !picture.querySelector('source'),
        'Picture candidates must be retained before source elements are removed',
    );
    const linked = [
        parseChapter(
            '<html xmlns="http://www.w3.org/1999/xhtml"><head><link rel="canonical" href="https://res.weread.qq.com/a.xhtml"/></head><body><a href="second.xhtml#end">Next</a></body></html>',
            readerUrl,
            'Text/first.xhtml',
        ),
        parseChapter(
            '<html xmlns="http://www.w3.org/1999/xhtml"><head><link rel="canonical" href="https://res.weread.qq.com/b.xhtml"/></head><body><p id="end">End</p></body></html>',
            readerUrl,
            'Text/second.xhtml',
        ),
    ].map((chapter) => ({
        ...chapter,
        title: 'Linked chapter',
        markup: serializer.serializeToString(chapter.body),
        anchors: new Set(Array.from(chapter.body.querySelectorAll('[id]'), (node) => node.id)),
    }));
    const linkedChapter = prepareChapter({
        parser: new DOMParser(),
        serializer,
        chapter: linked[0]!,
        index: 0,
        chapters: linked,
        documents: chapterIndex(linked),
        resolve,
        use: () => {},
    });
    check(
        linkedChapter.source.includes('href="chapter_0002.xhtml#end"'),
        'Archive links must resolve even when canonical URLs differ',
    );
    const png = Uint8Array.fromBase64(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
    );
    const epub = await buildEpub({
        title: 'Safari Fixture',
        language: 'en-US',
        chapters: [prepared[0]!, { ...prepared[1]!, parent: 0, stylesheet: 1 }],
        stylesheets: [css, ''],
        assets: [{ href: 'images/shared.png', mediaType: 'image/png', data: png }],
        now: Date.now(),
    });
    return new Uint8Array(await epub.arrayBuffer()).toBase64();
}
