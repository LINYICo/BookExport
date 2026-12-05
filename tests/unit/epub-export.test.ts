import { execFileSync } from 'node:child_process';
import { mkdtempDisposable, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, mock, test } from 'bun:test';
import { mockFetch } from '../fixtures/fetch.ts';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { GOLDEN_SHARDS } from '../fixtures/shards.ts';
import {
    md5Hex,
    wereadE,
    sortedQuery,
    wereadSign,
    buildContentParams,
    checkedBody,
    decodePayload,
    decodeContentShards,
    swapPositions,
} from '../../src/weread/protocol.ts';
import {
    parseReaderState,
    createWeReadClient,
    extractInitialState,
    normalizeCatalog,
    selectExportableChapters,
} from '../../src/weread/client.ts';
import { makeChapterXhtml } from '../../src/epub/document.ts';
import { buildEpub, completeChapterStyles, sanitizeFilename } from '../../src/epub/builder.ts';
import { createEbookExport } from '../../src/export.ts';
import { buildZip } from '../../src/epub/zip.ts';

afterEach(() => {
    mock.restore();
});

const GOLDEN_E = {
    '43208843': 'c9c321c07293508bc9c79df',
    '42': 'a1d32a6022aa1d0c6e83eb4',
    '0': 'cfc32da010cfcd208495488',
    '1756500000': '4bd32a307a7834d0g010930',
    '12345678901': 'bfd32730775bcd15g011abd',
    '1000000001': '404327f075f5e100g011f8e',
    abc123: 'e9942030c6162633132334b4',
    '\u5c01\u9762': '41242b1085c019762412b2f',
};

const GOLDEN_QUERY =
    'b=c9c321c07293508bc9c79df&c=a1d32a6022aa1d0c6e83eb4&ct=1756500000' +
    '&pc=4bd32a307a7834d0g010930&prevChapter=false&ps=4bd32a307a7834d0g010930&r=9801&sc=1&st=0';
const GOLDEN_SIGN = 'e01b786e';

const GOLDEN_PARAMS = {
    b: 'c9c321c07293508bc9c79df',
    c: 'a1d32a6022aa1d0c6e83eb4',
    r: '9801',
    ct: '1756500000',
    ps: 'abc',
    pc: '4bd32a307a7834d0g010930',
    sc: 1,
    prevChapter: false,
    st: 0,
    s: '961407fa',
};

const GOLDEN_PARAMS_COLLISION = {
    b: 'c9c321c07293508bc9c79df',
    c: 'a1d32a6022aa1d0c6e83eb4',
    r: '9801',
    ct: '1756500001',
    ps: '4bd32a307a7834d0g010930',
    pc: '973328007a7834d0g011ec5',
    sc: 1,
    prevChapter: false,
    st: 0,
    s: '8ead6a96',
};

const DECODE_PARA =
    '<p>\u7b2c\u4e00\u6bb5\uff1a\u4e2d\u6587\u4e0e ASCII \u6df7\u6392 mixed 123\u3002</p><p>\u7b2c\u4e8c\u6bb5 <b>\u52a0\u7c97</b> \u4e0e <i>\u659c\u4f53</i>\u3002</p>';
const GOLDEN_DECODED = DECODE_PARA.repeat(8) + '<p>\uFFFF</p>'.repeat(8);

const GOLDEN_PAYLOAD = GOLDEN_SHARDS.map((shard) => shard.slice(32)).join('');

test('md5Hex matches known vectors and Node crypto', () => {
    assert.equal(md5Hex(''), 'd41d8cd98f00b204e9800998ecf8427e');
    assert.equal(md5Hex('abc'), '900150983cd24fb0d6963f7d28e17f72');
    for (const sample of ['Unicode \u2603', 'x'.repeat(500) + '\u2603' + 'y'.repeat(130)]) {
        const expected = crypto.createHash('md5').update(sample, 'utf8').digest('hex');
        assert.equal(md5Hex(sample), expected);
    }
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    const expected = crypto.createHash('md5').update(bytes).digest('hex');
    assert.equal(md5Hex(bytes), expected);
});

test('MD5 matches Node crypto at padding boundaries and for byte views', () => {
    for (const size of [0, 1, 55, 56, 63, 64, 65, 119, 120, 127, 128, 129, 1024 * 1024]) {
        const bytes = Uint8Array.from({ length: size + 7 }, (_, index) => index % 251);
        const view = bytes.subarray(3, size + 3);
        assert.equal(md5Hex(view), crypto.createHash('md5').update(view).digest('hex'));
    }
});

test('wereadE matches reference vectors for numeric, multi-block, and Unicode input', () => {
    for (const [input, expected] of Object.entries(GOLDEN_E)) {
        assert.equal(wereadE(input), expected, input);
    }
});

test('sortedQuery sorts parameters by key', () => {
    const params = {
        st: 0,
        r: '9801',
        sc: 1,
        prevChapter: false,
        ps: '4bd32a307a7834d0g010930',
        pc: '4bd32a307a7834d0g010930',
        ct: '1756500000',
        c: 'a1d32a6022aa1d0c6e83eb4',
        b: 'c9c321c07293508bc9c79df',
    };
    assert.equal(sortedQuery(params), GOLDEN_QUERY);
});

test('wereadSign matches the reference signature', () => {
    assert.equal(wereadSign(GOLDEN_QUERY), GOLDEN_SIGN);
});

test('buildContentParams matches the reference with fixed time and randomness', () => {
    const params = buildContentParams({
        bookId: '43208843',
        chapterUid: 42,
        psvts: 'abc',
        now: 1756500000000,
        random: 0.0099,
    });
    assert.deepEqual(params, GOLDEN_PARAMS);
});

test('buildContentParams increments ct when its encoding matches psvts', () => {
    const params = buildContentParams({
        bookId: '43208843',
        chapterUid: 42,
        psvts: wereadE('1756500000'),
        now: 1756500000000,
        random: 0.0099,
    });
    assert.deepEqual(params, GOLDEN_PARAMS_COLLISION);
});

test('buildContentParams sets st to 1 for CSS shards', () => {
    const params = buildContentParams({
        bookId: '43208843',
        chapterUid: 42,
        psvts: 'abc',
        now: 1756500000000,
        random: 0.0099,
        style: true,
    });
    assert.equal(params.st, 1);
});

test('checkedBody verifies checksums and rejects truncated shards', () => {
    const body = 'hello-shard-body';
    const prefix = md5Hex(body).toUpperCase();
    assert.equal(checkedBody(prefix + body), body);

    const badPrefix = prefix.slice(0, 31) + (prefix.endsWith('0') ? '1' : '0');
    assert.throws(() => checkedBody(badPrefix + body), /MD5 mismatch/);

    assert.equal(checkedBody(''), '');
    assert.throws(() => checkedBody('short'), /MD5 mismatch/);
    assert.throws(() => checkedBody('x'.repeat(32)), /MD5 mismatch/);
});

test('decodePayload decodes the base64url reference payload with UTF-8 text', () => {
    assert.equal(decodePayload(GOLDEN_PAYLOAD), GOLDEN_DECODED);
});

test('decodePayload accepts the original Base64 alphabets and ignores payload separators', () => {
    assert.equal(decodePayload('ZVsSGbG8?'), 'Hello');
    assert.equal(decodePayload('ZC/4K'), '\u083f');
    assert.equal(decodePayload('ZC_4K'), '\u083f');
    assert.equal(decodePayload('ZA'), '');
});

test('decodeContentShards joins three shards before decoding', () => {
    assert.equal(
        decodeContentShards(GOLDEN_SHARDS[0], GOLDEN_SHARDS[1], GOLDEN_SHARDS[2]),
        GOLDEN_DECODED,
    );
});

test('prefix-only shards decode to an empty string', () => {
    const empty = md5Hex('').toUpperCase();
    assert.equal(decodeContentShards(empty, empty, empty), '');
    assert.throws(() => decodeContentShards(empty, '', empty), /Missing chapter shard/);
});

test('parseReaderState extracts book metadata and psvts', () => {
    const state = parseReaderState({
        reader: {
            bookInfo: {
                bookId: '43208843',
                title: 'Continuous Delivery 2.0',
                author: 'Qiao Liang',
            },
            psvts: 'ps-token',
        },
    });
    assert.deepEqual(state, {
        bookId: '43208843',
        title: 'Continuous Delivery 2.0',
        author: 'Qiao Liang',
        psvts: 'ps-token',
    });
});

test('parseReaderState requires a book ID and uses it as the fallback title', () => {
    assert.throws(() => parseReaderState({ reader: {} }), /Open a book/);
    assert.throws(() => parseReaderState(null), /Open a book/);
    const state = parseReaderState({ reader: { bookInfo: { bookId: '42' }, psvts: '' } });
    assert.equal(state.title, '42');
});

test('normalizeCatalog accepts data, books, and unwrapped lists', () => {
    const chapters = [{ chapterUid: 1, title: 'Chapter One', wordCount: 100 }];
    assert.deepEqual(
        normalizeCatalog({ data: [{ bookId: '42', updated: chapters }] }, '42'),
        chapters,
    );
    assert.deepEqual(
        normalizeCatalog({ books: [{ book: { bookId: '42' }, chapterInfos: chapters }] }, '42'),
        chapters,
    );
    assert.deepEqual(
        normalizeCatalog([{ bookId: 'other' }, { bookId: '42', updated: chapters }], '42'),
        chapters,
    );
});

test('normalizeCatalog skips entries without a chapter UID and reports missing books', () => {
    const chapters = [{ chapterUid: 1 }, { title: 'Invalid entry' }, null];
    const result = normalizeCatalog({ data: [{ bookId: '42', updated: chapters }] }, '42');
    assert.deepEqual(result, [{ chapterUid: 1 }]);
    assert.throws(() => normalizeCatalog({ data: [{ bookId: 'other' }] }, '42'), /catalog/);
});

test('normalizeCatalog validates fields and excludes untrusted metadata', () => {
    const chapters = [
        { chapterUid: 1, title: 'Valid', wordCount: '0', parentChapterUid: 2, href: 'a.xhtml' },
        {
            chapterUid: '3',
            href: 42,
            files: ['../wrong.xhtml', 'https://invalid.test/wrong.xhtml', 'Text/Chapter3.xhtml'],
            parentChapterUid: {},
            sections: [{ id: 2, title: 'Ignored' }],
        },
        { chapterUid: 4, title: 42 },
        { chapterUid: 5, wordCount: false },
        { chapterUid: true },
    ];
    assert.deepEqual(normalizeCatalog({ bookId: '42', chapters }, '42'), [
        { chapterUid: 1, title: 'Valid', wordCount: '0', parentChapterUid: '2', href: 'a.xhtml' },
        { chapterUid: '3', file: 'Text/Chapter3.xhtml' },
    ]);
});

test('chapter selection keeps image and front-matter leaves and preserves group ancestry', () => {
    const chapters = [
        { chapterUid: 20, title: 'Part One', wordCount: 0 },
        { chapterUid: 21, title: 'Illustrations', parentChapterUid: '20', wordCount: 0 },
        { chapterUid: 22, title: 'Copyright', parentChapterUid: '20' },
        { chapterUid: '021', title: 'Duplicate entry', wordCount: 200 },
        { chapterUid: 23, title: '\u5c01\u9762', wordCount: 2 },
        { chapterUid: -1, title: 'Invalid ID' },
        { chapterUid: 'NaN', title: 'Invalid ID' },
    ];
    const result = selectExportableChapters(chapters);
    assert.deepEqual(
        result.map((chapter) => chapter.chapterUid),
        [21, 22],
    );
    assert.deepEqual(result[0]?.sections, [{ id: 20, title: 'Part One' }]);
    assert.deepEqual(result[1]?.sections, [{ id: 20, title: 'Part One' }]);
});

test('makeChapterXhtml includes the title, stylesheet link, and chapter body', () => {
    const xhtml = makeChapterXhtml('First <chapter>', '<p>Chapter text</p>');
    assert.ok(xhtml.includes('<title>First &lt;chapter&gt;</title>'));
    assert.ok(xhtml.includes('<h1>First &lt;chapter&gt;</h1>'));
    assert.ok(xhtml.includes('href="../styles/weread.css"'));
    assert.ok(xhtml.includes('<p>Chapter text</p>'));
});

function readZipEntries(archive: Uint8Array<ArrayBuffer>) {
    const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
    let eocd = -1;
    for (let i = archive.length - 22; i >= 0; i--) {
        if (view.getUint32(i, true) === 0x06054b50) {
            eocd = i;
            break;
        }
    }
    assert.notEqual(eocd, -1, 'missing end of central directory');
    assert.equal(view.getUint32(eocd, true), 0x06054b50, 'end of central directory signature');
    assert.equal(view.getUint16(eocd + 4, true), 0, 'disk number is zero');
    const count = view.getUint16(eocd + 10, true);
    let at = view.getUint32(eocd + 16, true);
    const entries = new Map<string, { method: number; text: () => string }>();
    for (let i = 0; i < count; i++) {
        assert.equal(view.getUint32(at, true), 0x02014b50, 'central directory signature');
        const method = view.getUint16(at + 10, true);
        const compSize = view.getUint32(at + 20, true);
        const uncompSize = view.getUint32(at + 24, true);
        const nameLen = view.getUint16(at + 28, true);
        const extraLen = view.getUint16(at + 30, true);
        const commentLen = view.getUint16(at + 32, true);
        const localOffset = view.getUint32(at + 42, true);
        const name = new TextDecoder().decode(archive.slice(at + 46, at + 46 + nameLen));

        const l = localOffset;
        assert.equal(view.getUint32(l, true), 0x04034b50, 'local file header signature: ' + name);
        const lNameLen = view.getUint16(l + 26, true);
        const lExtraLen = view.getUint16(l + 28, true);
        const dataStart = l + 30 + lNameLen + lExtraLen;
        const raw = archive.slice(dataStart, dataStart + compSize);
        const data = method === 0 ? raw : new Uint8Array(zlib.inflateRawSync(raw));
        assert.equal(view.getUint32(at + 16, true), zlib.crc32(data), 'CRC32: ' + name);
        assert.equal(data.length, uncompSize, 'uncompressed size: ' + name);
        entries.set(name, { method, text: () => new TextDecoder().decode(data) });
        at += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
}

async function validatedEpub(options: Parameters<typeof buildEpub>[0]) {
    const archive = await buildEpub(options);
    await using temp = await mkdtempDisposable(join(tmpdir(), 'bookexport-unit-'));
    const file = join(temp.path, 'fixture.epub');
    await writeFile(file, new Uint8Array(await archive.arrayBuffer()));
    execFileSync(process.env.EPUBCHECK_BIN || 'epubcheck', ['--failonwarnings', file], {
        timeout: 60000,
    });
    return archive;
}

test('buildEpub produces an EPUB readable as a standard ZIP archive', async () => {
    const archive = await validatedEpub({
        title: 'Test Book',
        author: 'Test Author',
        language: 'zh-cn',
        chapters: [
            { title: 'Chapter One', source: '<p>First chapter text</p>' },
            {
                title: 'Second <chapter>',
                source: '<p>Second chapter text</p><p>[Illustration: Figure A]</p>',
            },
        ],
        stylesheets: ['p{margin:0}'],
        now: 1756500000000,
    });

    const entries = readZipEntries(new Uint8Array(await archive.arrayBuffer()));
    assert.deepEqual(
        [...entries.keys()],
        [
            'mimetype',
            'META-INF/container.xml',
            'OEBPS/content.opf',
            'OEBPS/nav.xhtml',
            'OEBPS/styles/weread.css',
            'OEBPS/text/chapter_0001.xhtml',
            'OEBPS/text/chapter_0002.xhtml',
        ],
    );

    assert.equal(entries.get('mimetype')?.method, 0, 'mimetype must be stored without compression');
    assert.equal(entries.get('mimetype')?.text(), 'application/epub+zip');

    const chapter1 = entries.get('OEBPS/text/chapter_0001.xhtml')?.text();
    assert.ok(chapter1?.includes('<title>Chapter One</title>'));
    assert.ok(chapter1?.includes('<p>First chapter text</p>'));

    const chapter2 = entries.get('OEBPS/text/chapter_0002.xhtml')?.text();
    assert.ok(chapter2?.includes('[Illustration: Figure A]'), 'placeholder text is preserved');
    assert.ok(chapter2 && !chapter2.includes('<img'));
    assert.ok(chapter2?.includes('<title>Second &lt;chapter&gt;</title>'));

    const opf = entries.get('OEBPS/content.opf')?.text();
    assert.ok(opf?.includes('<dc:title>Test Book</dc:title>'));
    assert.ok(opf?.includes('<dc:creator>Test Author</dc:creator>'));
    assert.ok(opf?.includes('<dc:language>zh-CN</dc:language>'));
    assert.ok(opf?.includes('dcterms:modified'));
    assert.ok(opf?.includes('href="text/chapter_0002.xhtml"'));

    const nav = entries.get('OEBPS/nav.xhtml')?.text();
    assert.ok(nav?.includes('href="text/chapter_0001.xhtml">Chapter One</a>'));

    assert.equal(entries.has('OEBPS/toc.ncx'), false);
    assert.ok(opf?.includes('<spine>'));
    assert.ok(!opf?.includes('toc.ncx'));

    assert.equal(entries.get('OEBPS/styles/weread.css')?.text(), 'p{margin:0}');
});

test('buildEpub supplies a fallback stylesheet', async () => {
    const archive = await validatedEpub({
        title: 'Book',
        author: '',
        chapters: [{ title: 'Chapter', source: '<p>x</p>' }],
        stylesheets: [],
        now: 1756500000000,
    });
    const entries = readZipEntries(new Uint8Array(await archive.arrayBuffer()));
    assert.ok(entries.get('OEBPS/styles/weread.css')?.text().includes('line-height'));
});

test('buildEpub omits the creator when the author is missing or blank', async () => {
    for (const author of [undefined, '', '  ']) {
        const archive = await validatedEpub({
            title: 'Book',
            author,
            chapters: [{ title: 'Chapter', source: '<p>x</p>' }],
            stylesheets: [],
            now: 1756500000000,
        });
        const opf = readZipEntries(new Uint8Array(await archive.arrayBuffer()))
            .get('OEBPS/content.opf')
            ?.text();
        assert.ok(opf);
        assert.doesNotMatch(opf, /<dc:creator\b/);
    }
});

test('buildEpub stores images without compression and lists them in the manifest', async () => {
    const png = await readFile('public/icons/icon48.png');
    const archive = await validatedEpub({
        title: 'Book',
        author: '',
        now: 1756500000000,
        assets: [{ href: 'images/pic.png', mediaType: 'image/png', data: png }],
        chapters: [
            {
                title: 'Chapter',
                source: '<p>x</p><div class="bodyPic"><img src="../images/pic.png" alt="Sample"/></div>',
            },
        ],
        stylesheets: [],
    });
    const entries = readZipEntries(new Uint8Array(await archive.arrayBuffer()));
    assert.ok([...entries.keys()].includes('OEBPS/images/pic.png'), 'the image entry exists');
    assert.equal(
        entries.get('OEBPS/images/pic.png')?.method,
        0,
        'the image is stored without recompression',
    );
    assert.ok(
        entries
            .get('OEBPS/content.opf')
            ?.text()
            .includes('href="images/pic.png" media-type="image/png"'),
        'the manifest lists the asset',
    );
    assert.ok(
        entries.get('OEBPS/text/chapter_0001.xhtml')?.text().includes('src="../images/pic.png"'),
    );
});

test('extractInitialState extracts state JSON from the reader HTML', () => {
    const html =
        '<!DOCTYPE html><script>window.__INITIAL_STATE__  =' +
        ' {"reader":{"bookInfo":{"bookId":"43208843"},"psvts":"ps","meta":[1,2]}};(function(){})();</script>';
    const state = parseReaderState(extractInitialState(html));
    assert.equal(state.bookId, '43208843');
    assert.equal(state.psvts, 'ps');
});

test('extractInitialState reports missing or malformed state', () => {
    assert.throws(
        () => extractInitialState('<html><body>Reader layout changed</body></html>'),
        /book details/,
    );
    assert.throws(
        () =>
            extractInitialState(
                '<script>window.__INITIAL_STATE__ = {broken};(function(){});</script>',
            ),
        /invalid book details/,
    );
});

test('createEbookExport reads the page source before requesting the catalog', async () => {
    const readerHtml =
        '<script>window.__INITIAL_STATE__ =' +
        ' {"reader":{"bookInfo":{"bookId":"43208843","title":"Test Book"},"psvts":"ps-token"}};(function(){});</script>';
    const catalog = JSON.stringify({
        data: [
            {
                bookId: '43208843',
                updated: [{ chapterUid: 1, title: 'Chapter One', wordCount: 100 }],
            },
        ],
    });
    const calls: {
        url: string;
        method: string;
        body: BodyInit | null | undefined;
        credentials: RequestCredentials | undefined;
    }[] = [];
    mockFetch(async (url, init) => {
        calls.push({
            url,
            method: init.method || 'GET',
            body: init.body,
            credentials: init.credentials,
        });
        if (init.method === 'POST' && url.includes('chapterInfos')) {
            return new Response(catalog);
        }
        if (init.method === 'POST') return new Response('{}');
        return new Response(readerHtml);
    });
    const win = {
        location: { href: 'https://weread.qq.com/web/reader/abc', pathname: '/web/reader/abc' },
    };
    const ex = createEbookExport({
        win,
        chapterDelayMs: () => 0,
        shardDelayMs: () => 0,
        emptyRetryDelaysMs: [1, 1],
    });
    assert.equal(ex.viewState().disabled, false, 'the reader URL enables the export button');
    ex.toggle();
    await new Promise((resolve) => setTimeout(resolve, 30));

    assert.deepEqual(
        calls[0],
        {
            url: 'https://weread.qq.com/web/reader/abc',
            method: 'GET',
            body: undefined,
            credentials: 'same-origin',
        },
        'the first request retrieves the page source',
    );
    assert.ok(calls.every((call) => call.credentials === 'same-origin'));
    const catalogBody = calls[1]?.body;
    assert.ok(typeof catalogBody === 'string');
    assert.equal(
        JSON.parse(catalogBody).bookIds[0],
        '43208843',
        'the book ID comes from the page source',
    );
    assert.ok(
        ex.viewState().message.includes('e_0'),
        'the export stops on an empty shard: ' + ex.viewState().message,
    );
});

test('createEbookExport renews and retries empty shards and explains how to recover', async () => {
    const readerHtml =
        '<script>window.__INITIAL_STATE__ =' +
        ' {"reader":{"bookInfo":{"bookId":"43208843","title":"Test Book"},"psvts":"ps-token"}};(function(){});</script>';
    const catalog = JSON.stringify({
        data: [
            {
                bookId: '43208843',
                updated: [{ chapterUid: 1, title: 'Chapter One', wordCount: 100 }],
            },
        ],
    });
    const calls: string[] = [];
    mockFetch(async (url, init) => {
        if (init.method === 'POST' && url.includes('renewal')) {
            calls.push('renewal');
            return new Response('{"succ":1}');
        }
        if (init.method === 'POST' && url.includes('e_0')) {
            calls.push('e_0');
            return new Response('{}');
        }
        if (init.method === 'POST' && url.includes('chapterInfos')) {
            calls.push('catalog');
            return new Response(catalog);
        }
        calls.push('other');
        return new Response(readerHtml);
    });
    const ex = createEbookExport({
        win: {
            location: {
                href: 'https://weread.qq.com/web/reader/abc',
                pathname: '/web/reader/abc',
            },
        },
        chapterDelayMs: () => 0,
        shardDelayMs: () => 0,
        resourceDelayMs: () => 0,
        emptyRetryDelaysMs: [1, 1],
    });
    ex.toggle();
    await new Promise((resolve) => setTimeout(resolve, 60));

    assert.equal(calls.filter((c) => c === 'e_0').length, 3, 'e_0 is requested three times');
    assert.equal(
        calls.filter((c) => c === 'renewal').length,
        2,
        'the session is renewed before each retry',
    );
    assert.ok(
        ex
            .viewState()
            .message.includes('Your session may have expired or WeRead may be limiting requests'),
        'the error explains how to recover: ' + ex.viewState().message,
    );
});

test('createEbookExport reports non-JSON chapterInfos responses', async () => {
    const readerHtml =
        '<script>window.__INITIAL_STATE__ =' +
        ' {"reader":{"bookInfo":{"bookId":"43208843","title":"Test Book"},"psvts":"ps"}};(function(){});</script>';
    mockFetch(async (url, init) => {
        if (init.method === 'POST' && url.includes('chapterInfos')) {
            return new Response('<html>Blocked by gateway</html>');
        }
        return new Response(readerHtml);
    });
    const ex = createEbookExport({
        win: {
            location: {
                href: 'https://weread.qq.com/web/reader/abc',
                pathname: '/web/reader/abc',
            },
        },
        chapterDelayMs: () => 0,
        shardDelayMs: () => 0,
        emptyRetryDelaysMs: [1, 1],
    });
    ex.toggle();
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.ok(
        ex.viewState().message.includes('Could not parse the chapterInfos response'),
        'error message: ' + ex.viewState().message,
    );
    assert.doesNotMatch(ex.viewState().message, /Blocked by gateway/);
});

test('sanitizeFilename removes invalid filename characters', () => {
    assert.equal(sanitizeFilename('a/b:c*d?"<>|'), 'abc*d?"<>|');
    assert.equal(sanitizeFilename('  Continuous Delivery 2.0 '), 'Continuous Delivery 2.0');
    assert.equal(sanitizeFilename(' /: '), 'bookexport');
});

test('cancelling during shard backoff finishes without renewing the session', async () => {
    const readerHtml =
        '<script>window.__INITIAL_STATE__ = ' +
        '{"reader":{"bookInfo":{"bookId":"42","title":"Test Book"},"psvts":"ps-token"}};(function(){});</script>';
    const catalog = JSON.stringify({
        data: [
            {
                bookId: '42',
                updated: [{ chapterUid: 1, title: 'Chapter One', wordCount: 100 }],
            },
        ],
    });
    const calls: string[] = [];
    const firstShard = Promise.withResolvers<void>();
    const finished = Promise.withResolvers<void>();
    mockFetch(async (url: string) => {
        calls.push(url);
        if (url.endsWith('/e_0')) {
            firstShard.resolve();
            return new Response('{}');
        }
        return new Response(url.endsWith('/chapterInfos') ? catalog : readerHtml);
    });

    const exporter = createEbookExport({
        win: {
            location: {
                href: 'https://weread.qq.com/web/reader/42',
                pathname: '/web/reader/42',
            },
        },
        emptyRetryDelaysMs: [1000],
        onStateChange: () => {
            if (!exporter.viewState().running) finished.resolve();
        },
    });
    exporter.toggle();
    await firstShard.promise;
    await new Promise((resolve) => setImmediate(resolve));
    exporter.toggle();
    await finished.promise;
    assert.equal(exporter.viewState().message, 'Export cancelled');
    assert.equal(calls.length, 3);
    assert.ok(calls.at(-1)?.endsWith('/e_0'));
}, 1500);

for (const step of ['reader request', 'chapter response body']) {
    test(
        'timeouts abort the ' + step + ' and leave the download available',
        async () => {
            const readerURL = 'https://weread.qq.com/web/reader/42';
            const readerHtml =
                '<script>window.__INITIAL_STATE__ = ' +
                '{"reader":{"bookInfo":{"bookId":"42","title":"Test Book"},"psvts":"ps-token"}};(function(){});</script>';
            const catalog = JSON.stringify({
                data: [
                    {
                        bookId: '42',
                        updated: [{ chapterUid: 1, title: 'Chapter One', wordCount: 100 }],
                    },
                ],
            });
            const finished =
                Promise.withResolvers<
                    ReturnType<ReturnType<typeof createEbookExport>['viewState']>
                >();
            const pendingSignals: AbortSignal[] = [];
            function waitForAbort(signal: AbortSignal) {
                pendingSignals.push(signal);
                return new Promise<never>((_, reject) => {
                    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
                });
            }
            mockFetch(async (url, { signal }) => {
                assert.ok(signal);
                if (url === readerURL) {
                    if (step === 'reader request') return waitForAbort(signal);
                    return new Response(readerHtml);
                }
                if (url.endsWith('/chapterInfos')) return new Response(catalog);
                assert.ok(url.endsWith('/e_0'));
                pendingSignals.push(signal);
                return new Response(
                    new ReadableStream({
                        start(controller) {
                            controller.enqueue(new TextEncoder().encode('first chunk'));
                        },
                    }),
                );
            });

            const exporter = createEbookExport({
                win: { location: { href: readerURL, pathname: '/web/reader/42' } },
                requestTimeoutMs: 30,
                onStateChange: () => {
                    if (!exporter.viewState().running) finished.resolve(exporter.viewState());
                },
            });
            exporter.toggle();
            const keepAlive = setTimeout(() => {}, 1500);
            const result = await finished.promise.finally(() => clearTimeout(keepAlive));
            assert.equal(pendingSignals[0]?.aborted, true);
            assert.equal(result.disabled, false);
            assert.equal(result.stage, 'failed');
            assert.equal(result.done, 0);
            assert.equal(result.total, step === 'reader request' ? 0 : 1);
            assert.match(result.message, /did not respond in time.*Retry download/);
        },
        1500,
    );
}

test('ZIP rejects overflow and respects cancellation', async () => {
    const entry = { name: 'mimetype', data: new Uint8Array() };
    await assert.rejects(
        buildZip(
            Array.from({ length: 65535 }, () => entry),
            Date.now(),
        ),
        /Too many files/,
    );
    await assert.rejects(
        buildZip([{ ...entry, name: 'a'.repeat(65536) }], Date.now()),
        /ZIP size limit/,
    );
    await assert.rejects(buildZip([entry], Date.now(), AbortSignal.abort()), {
        name: 'AbortError',
    });
});

test('ZIP rejects duplicate and unsafe paths before writing an archive', async () => {
    const entry = { name: 'a.txt', data: new Uint8Array() };
    await assert.rejects(buildZip([entry, entry], Date.now()), /Duplicate ZIP entry/);
    for (const name of ['../x', 'a/../../x', '/x', 'a\\b', 'c:x', 'a//b']) {
        await assert.rejects(buildZip([{ ...entry, name }], Date.now()), /Invalid ZIP entry/);
    }
});

test('macOS filenames preserve valid names, extensions, and Unicode byte boundaries', () => {
    assert.equal(sanitizeFilename('CON.epub'), 'CON');
    assert.equal(sanitizeFilename('COM1 .note'), 'COM1 .note');
    assert.equal(sanitizeFilename('Name...  '), 'Name');
    assert.equal(sanitizeFilename('Name.EPUB.epub'), 'Name');
    const long = sanitizeFilename('\u{1f4d6}'.repeat(100));
    assert.equal(Buffer.byteLength(long), 248);
    assert.equal(Array.from(long).length, 62);
});

test('ZIP cancels while compressing a large entry', async () => {
    const job = new AbortController();
    const bytes = new Uint8Array(24 * 1024 * 1024);
    const archive = buildZip([{ name: 'chapter.xhtml', data: bytes }], Date.now(), job.signal);
    setImmediate(() => job.abort());
    await assert.rejects(archive, { name: 'AbortError' });
});

test('access errors distinguish signing in from book permission without exposing response details', async () => {
    const exporter = createWeReadClient(new AbortController().signal, 1000, [], () => 0);
    let status = 401;
    mockFetch(async () => new Response('private response text', { status }));
    await assert.rejects(
        exporter.reader('https://weread.qq.com/web/reader/sample'),
        (error: unknown) =>
            error instanceof Error &&
            /session expired/.test(error.message) &&
            !error.message.includes('private response text'),
    );
    status = 403;
    await assert.rejects(
        exporter.reader('https://weread.qq.com/web/reader/sample'),
        (error: unknown) =>
            error instanceof Error &&
            /denied access/.test(error.message) &&
            !error.message.includes('private response text'),
    );
});

test('stylesheet requests distinguish empty styles, retrieval failures, bad checksums and cancellation', async () => {
    const controller = new AbortController();
    const client = createWeReadClient(controller.signal, 1000, [], () => 0);
    const book = { bookId: '42', title: 'Test', author: '', psvts: '1' };
    const chapter = { chapterUid: 1 };
    let response = new Response('');
    mockFetch(async () => response);
    assert.deepEqual(await client.css(book, chapter), { status: 'ok', css: '' });
    response = new Response('private response', { status: 500 });
    assert.deepEqual(await client.css(book, chapter), { status: 'request' });
    response = new Response(null, { status: 503 });
    await assert.rejects(client.css(book, chapter), /HTTP 503/);
    response = new Response('x'.repeat(33));
    assert.deepEqual(await client.css(book, chapter), { status: 'decode' });
    controller.abort();
    await assert.rejects(client.css(book, chapter), { name: 'AbortError' });
});

test('explicit server throttling stops requests and preserves Retry-After', async () => {
    let calls = 0;
    mockFetch(async () => {
        calls++;
        return new Response(null, { status: 429, headers: { 'Retry-After': '120' } });
    });
    const client = createWeReadClient(new AbortController().signal, 1000, [1, 1], () => 0);
    const book = { bookId: '1', title: 'Fixture', author: '', psvts: 'fixture' };
    const chapter = { chapterUid: 1 };
    await assert.rejects(client.chapter(book, chapter), /Wait at least 120 seconds/);
    assert.equal(calls, 1);
    await assert.rejects(client.css(book, chapter), /Wait at least 120 seconds/);
    assert.equal(calls, 2);
});

test('a throttled renewal does not resend the chapter request', async () => {
    const calls: string[] = [];
    mockFetch(async (url: string) => {
        calls.push(url);
        return url.includes('renewal')
            ? new Response(null, { status: 429, headers: { 'Retry-After': '60' } })
            : new Response('{}');
    });
    const client = createWeReadClient(new AbortController().signal, 1000, [1, 1], () => 0);
    const book = { bookId: '1', title: 'Fixture', author: '', psvts: 'fixture' };
    await assert.rejects(client.chapter(book, { chapterUid: 1 }), /Wait at least 60 seconds/);
    assert.deepEqual(calls, ['/web/book/chapter/e_0', '/web/login/renewal']);
});

test('sparse chapter decoding matches the full-array reference', () => {
    for (const length of [0, 1, 3, 4, 10, 11, 100, 1024, 1048576]) {
        const source = 'aB3?+/\u4e2d_9'.repeat(Math.ceil(length / 9)).slice(0, length);
        const chars = source.split('');
        const positions = swapPositions(source);
        for (let i = positions.length - 1; i >= 0; i -= 2) {
            for (const k of [1, 0]) {
                const left = (positions[i] ?? 0) + k;
                const right = (positions[i - 1] ?? 0) + k;
                const original = chars[left] ?? '';
                chars[left] = chars[right] ?? '';
                chars[right] = original;
            }
        }
        const clean = chars.join('').replace(/[^A-Za-z0-9+/_-]/g, '');
        const normalized = clean.length % 4 === 1 ? clean.slice(0, -1) : clean;
        const expected = new TextDecoder().decode(Buffer.from(normalized, 'base64'));
        assert.equal(decodePayload('Z' + source), expected);
    }
});

test('missing chapter styles use a shared style only when unambiguous', () => {
    const shared = new Map([['p { color: red; }', 0]]);
    assert.deepEqual(completeChapterStyles(shared, [0, undefined]), {
        fallbackStyle: 0,
        stylesheetMissing: false,
    });
    const mixed = new Map([
        ['p { color: red; }', 0],
        ['p { color: blue; }', 1],
    ]);
    assert.deepEqual(completeChapterStyles(mixed, [0, undefined, 1]), {
        fallbackStyle: 2,
        stylesheetMissing: true,
    });
    assert.equal(mixed.get(''), 2);
    assert.deepEqual(completeChapterStyles(new Map(), [undefined]), {
        fallbackStyle: 0,
        stylesheetMissing: true,
    });
    assert.deepEqual(completeChapterStyles(mixed, [0, 1]), {
        fallbackStyle: 0,
        stylesheetMissing: false,
    });
});

test('ZIP avoids compression when it would increase the entry size', async () => {
    const archive = await buildZip(
        [
            { name: 'tiny.txt', data: new Uint8Array([65]) },
            { name: 'large.txt', data: new TextEncoder().encode('x'.repeat(4096)) },
        ],
        Date.now(),
    );
    const bytes = new Uint8Array(await archive.arrayBuffer());
    const view = new DataView(bytes.buffer);
    assert.equal(view.getUint16(8, true), 0);
    const next = 30 + view.getUint16(26, true) + view.getUint32(18, true);
    assert.equal(view.getUint32(next, true), 0x04034b50);
    assert.equal(view.getUint16(next + 8, true), 8);
});

test('chapter requests reuse the reader session and refresh signatures after renewal', async () => {
    const url = 'https://weread.qq.com/web/reader/42';
    let reads = 0;
    let renewals = 0;
    let rejectNext = false;
    const tokens: string[] = [];
    mockFetch(async (path, init) => {
        if (path === url) {
            reads++;
            return new Response(
                '<script>window.__INITIAL_STATE__ = {"reader":{"bookInfo":{"bookId":"42"},"psvts":"token-' +
                    reads +
                    '"}};(function(){});</script>',
            );
        }
        if (path.endsWith('/renewal')) {
            renewals++;
            return new Response('{"succ":1}');
        }
        const params = JSON.parse(String(init.body));
        tokens.push(params.ps);
        if (rejectNext) {
            rejectNext = false;
            return new Response('{"errcode":-2012}');
        }
        const index = path.endsWith('/e_0') ? 0 : path.endsWith('/e_1') ? 1 : 2;
        return new Response(GOLDEN_SHARDS[index]);
    });
    const client = createWeReadClient(new AbortController().signal, 1000, [1], () => 0);
    const book = await client.reader(url);
    await client.chapter(book, { chapterUid: 1 });
    await client.chapter(book, { chapterUid: 2 });
    assert.equal(reads, 1);
    assert.deepEqual(tokens, Array(6).fill('token-1'));
    rejectNext = true;
    await client.chapter(book, { chapterUid: 3 });
    assert.equal(renewals, 1);
    assert.equal(reads, 2);
    assert.deepEqual(tokens.slice(6), ['token-1', 'token-2', 'token-2', 'token-2']);
});

test('EPUB packaging releases owned inputs while retaining the complete archive', async () => {
    const chapters = [{ title: 'Chapter', source: '<p>Text survives packaging.</p>' }];
    const stylesheets = ['p{color:red}'];
    const assets = [
        { href: 'images/fixture.png', mediaType: 'image/png', data: new Uint8Array([1, 2, 3]) },
    ];
    const options = { title: 'Book', chapters, stylesheets, assets, now: Date.now() };
    await buildEpub(options);
    assert.equal(assets[0]!.data.length, 3);
    assert.equal(chapters[0]!.source, '<p>Text survives packaging.</p>');
    const archive = await buildEpub({ ...options, consume: true });
    const entries = readZipEntries(new Uint8Array(await archive.arrayBuffer()));
    assert.ok(entries.get('OEBPS/text/chapter_0001.xhtml')?.text().includes('Text survives'));
    assert.equal(entries.get('OEBPS/styles/weread.css')?.text(), 'p{color:red}');
    assert.equal(entries.get('OEBPS/images/fixture.png')?.text(), '\u0001\u0002\u0003');
    assert.equal(assets[0]!.data.length, 0);
    assert.equal(chapters[0]!.source, '');
    assert.equal(stylesheets[0], '');
});

test('chapter selection retains file-backed parents without word counts', () => {
    const chapters = selectExportableChapters([
        { chapterUid: 1, title: 'Illustrated opening', file: 'Text/first.xhtml', wordCount: 0 },
        { chapterUid: 2, title: 'Text', parentChapterUid: '1' },
    ]);
    assert.deepEqual(chapters.map(({ chapterUid }) => chapterUid), [1, 2]);
    assert.equal(chapters[1]?.parentChapterUid, '1');
});

test('reader decoding preserves UTF-8 characters split across response chunks', async () => {
    const source =
        '<script>window.__INITIAL_STATE__ = {"reader":{"bookInfo":{"bookId":"42","title":"中文📖"},"psvts":"token"}};(function(){});</script>';
    const bytes = new TextEncoder().encode(source);
    mockFetch(async () =>
        new Response(
            new ReadableStream({
                start(controller) {
                    for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
                    controller.close();
                },
            }),
        ),
    );
    const client = createWeReadClient(new AbortController().signal, 1000, [], () => 0);
    assert.equal((await client.reader('https://weread.qq.com/web/reader/42')).title, '中文📖');
});

test('an empty chapter response is retried before downloading later shards', async () => {
    const calls: string[] = [];
    let first = true;
    mockFetch(async (path) => {
        calls.push(path);
        if (path.endsWith('/renewal')) return new Response('{"succ":1}');
        if (first) {
            first = false;
            return new Response('');
        }
        const index = path.endsWith('/e_0') ? 0 : path.endsWith('/e_1') ? 1 : 2;
        return new Response(GOLDEN_SHARDS[index]);
    });
    const client = createWeReadClient(new AbortController().signal, 1000, [0], () => 0);
    const book = { bookId: '42', title: 'Fixture', author: '', psvts: 'token' };
    assert.equal(await client.chapter(book, { chapterUid: 1 }), GOLDEN_DECODED);
    assert.deepEqual(calls, [
        '/web/book/chapter/e_0',
        '/web/login/renewal',
        '/web/book/chapter/e_0',
        '/web/book/chapter/e_1',
        '/web/book/chapter/e_3',
    ]);
});
