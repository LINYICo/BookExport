import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'bun:test';
import { mockFetch } from '../fixtures/fetch.ts';
import { createAssetQueue } from '../../src/assets.ts';
import { readBounded } from '../../src/io.ts';
import {
    downloadResource,
    resourceLimit,
    httpsURL,
    resourceFormat,
    resourceURL,
    type ResourceResponse,
} from '../../src/resource.ts';

let testController: AbortController;
const cleanup: (() => void)[] = [];

beforeEach(() => {
    testController = new AbortController();
});

afterEach(() => {
    testController.abort();
    for (const dispose of cleanup.splice(0)) dispose();
    mock.restore();
});

const base = 'https://assets.weread.qq.com/books/intro.xhtml';
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

test('resourceFormat identifies images by their signatures', () => {
    assert.deepEqual(
        resourceFormat(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1])),
        { ext: '.png', mediaType: 'image/png' },
    );
    assert.deepEqual(resourceFormat(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1])), {
        ext: '.jpg',
        mediaType: 'image/jpeg',
    });
    assert.deepEqual(resourceFormat(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x37, 0x61])), {
        ext: '.gif',
        mediaType: 'image/gif',
    });
    assert.deepEqual(resourceFormat(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])), {
        ext: '.gif',
        mediaType: 'image/gif',
    });
    assert.deepEqual(
        resourceFormat(
            new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
        ),
        { ext: '.webp', mediaType: 'image/webp' },
    );
    assert.equal(resourceFormat(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])), null);
    assert.equal(resourceFormat(new Uint8Array([0xff, 0xd8])), null, 'truncated data is rejected');
});

test('resourceFormat identifies fonts by their signatures', () => {
    for (const [signature, ext] of [
        ['wOF2', '.woff2'],
        ['wOFF', '.woff'],
        ['OTTO', '.otf'],
    ] as const) {
        assert.equal(resourceFormat(new TextEncoder().encode(signature))?.ext, ext);
    }
    assert.deepEqual(resourceFormat(new Uint8Array([0, 1, 0, 0])), {
        ext: '.ttf',
        mediaType: 'font/ttf',
    });
    assert.equal(resourceFormat(new Uint8Array([0, 1, 0])), null);
});

test('HTTPS links and resource addresses use distinct host and fragment policies', () => {
    const address = 'https://example.org/book#chapter';
    assert.equal(httpsURL(address)?.href, address);
    assert.equal(resourceURL(address), undefined);
    assert.equal(httpsURL('#chapter', base)?.hash, '#chapter');
    assert.equal(resourceURL('#chapter', base), undefined);
    assert.equal(resourceURL('  #chapter', base), undefined);
    assert.equal(httpsURL(''), undefined);
    assert.equal(httpsURL('invalid relative URL'), undefined);
    assert.equal(httpsURL('http://weread.qq.com/'), undefined);
    assert.equal(httpsURL('https://user@weread.qq.com/'), undefined);
    assert.equal(httpsURL('https://weread.qq.com:123/'), undefined);
});

test('the book queue enforces its bound and assigns paths in discovery order', async () => {
    const active = new Map<string, ReturnType<typeof Promise.withResolvers<ResourceResponse>>>();
    const seen: string[] = [];
    let peak = 0;
    const signal = new AbortController().signal;
    const queue = createAssetQueue(
        async (url) => {
            const gate = Promise.withResolvers<ResourceResponse>();
            active.set(url, gate);
            peak = Math.max(peak, active.size);
            seen.push(url);
            const result = await gate.promise;
            active.delete(url);
            return result;
        },
        signal,
        () => 0,
    );
    await queue.add(
        ['one.png', 'two.png?edition=1', 'three.png', 'four.png', 'five.png', 'six.png'],
        base,
    );
    await queue.add(['one.png#ignored', 'five.png', 'two.png?edition=2'], base);
    assert.equal(peak, 4);
    assert.equal(seen.length, 4);
    const settle = async (name: string, outcome: ResourceResponse) => {
        const url = new URL(name, base).href;
        for (let i = 0; i < 40 && !active.has(url); i++)
            await new Promise((resolve) => setTimeout(resolve, 5));
        const gate = active.get(url);
        assert.ok(gate, 'Active resource: ' + name);
        gate.resolve(outcome);
    };
    await settle('four.png', { status: 'timeout' });
    await settle('two.png?edition=1', { status: 'downloaded', data: png });
    await settle('one.png', { status: 'downloaded', data: png });
    await settle('three.png', { status: 'downloaded', data: png });
    for (const name of ['five.png', 'six.png', 'two.png?edition=2'])
        await settle(name, { status: 'downloaded', data: png });
    await queue.drain();
    assert.equal(peak, 4);
    assert.equal(seen.length, 7);
    assert.equal(queue.path('one.png', base), '../images/image_1.png');
    assert.equal(queue.path('two.png?edition=2', base), '../images/image_7.png');
    assert.equal(queue.result().unavailable, 1);
});

test('draining a finished resource queue skips the final cooldown', async () => {
    const cooling = Promise.withResolvers<void>();
    const queue = createAssetQueue(
        async () => ({ status: 'downloaded', data: png }),
        testController.signal,
        () => {
            cooling.resolve();
            return 60000;
        },
    );
    await queue.add(['one.png'], base);
    await cooling.promise;
    await queue.drain();
    assert.equal(queue.result().assets.length, 1);
}, 1000);

test('resource reservations cap reads and preserve other images when the budget is reached', async () => {
    const limits: number[] = [];
    const queue = createAssetQueue(
        async (_url, limit) => {
            limits.push(limit);
            return limit >= png.length ? { status: 'downloaded', data: png } : { status: 'limit' };
        },
        new AbortController().signal,
        () => 0,
        { budget: 20, maxResource: 8 },
    );
    await queue.add(['first.png', 'second.png', 'third.png'], base);
    await queue.drain();
    assert.deepEqual(limits, [8, 6, 6]);
    assert.equal(queue.result().unavailable, 2);
    assert.equal(queue.result().assets.length, 1);
});

test('closing a cancelled queue settles active downloads and drops pending work', async () => {
    const job = new AbortController();
    let started = 0;
    const queue = createAssetQueue(
        async (_url, _limit, signal) => {
            started++;
            return await new Promise<ResourceResponse>((resolve) => {
                signal.addEventListener('abort', () => resolve({ status: 'cancelled' }), {
                    once: true,
                });
            });
        },
        job.signal,
        () => 0,
    );
    await queue.add(
        Array.from({ length: 20 }, (_, n) => n + '.png'),
        base,
    );
    job.abort();
    await queue.drain();
    assert.equal(started, 4);
    assert.equal(queue.result().unavailable, 0);
});

test('stream limit applies to both declared and undeclared lengths', async () => {
    const signal = new AbortController().signal;
    await assert.rejects(
        readBounded(new Response('small', { headers: { 'content-length': '99' } }), 6, signal),
        /size limit/,
    );
    await assert.rejects(
        readBounded(new Response('too long', { headers: { 'content-length': '1' } }), 6, signal),
        /size limit/,
    );
    await assert.rejects(readBounded(new Response('too long'), 6, signal), /size limit/);
    assert.equal(
        new TextDecoder().decode(await readBounded(new Response('small'), 6, signal)),
        'small',
    );
});

test('resource identifiers preserve meaningful queries and reject unauthorized addresses', () => {
    assert.equal(
        resourceURL('../pic.png?version=2#part', base),
        'https://assets.weread.qq.com/pic.png?version=2',
    );
    assert.equal(
        resourceURL('https://assets.myqcloud.com/pic.png'),
        'https://assets.myqcloud.com/pic.png',
    );
    for (const url of [
        'https://weread.qq.com.other.invalid/img',
        'https://abc@weread.qq.com/img',
        'https://weread.qq.com:123/img',
        'http://weread.qq.com/img',
    ])
        assert.equal(resourceURL(url), undefined);
});

test('large chapter discovery pauses while the pending queue is full', async () => {
    const job = new AbortController();
    let started = 0;
    const queue = createAssetQueue(
        async (_url, _limit, signal) => {
            started++;
            return await new Promise<ResourceResponse>((resolve) => {
                signal.addEventListener('abort', () => resolve({ status: 'cancelled' }), {
                    once: true,
                });
            });
        },
        job.signal,
        () => 0,
    );
    let submitted = false;
    const adding = queue
        .add(
            Array.from({ length: 200 }, (_, n) => n + '.png'),
            base,
        )
        .finally(() => {
            submitted = true;
        });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(submitted, false);
    assert.equal(started, 4);
    job.abort();
    await assert.rejects(adding, { name: 'AbortError' });
    await queue.drain();
});

test('mistyped resources free their reservation and counts are independent of path lookups', async () => {
    const limits: number[] = [];
    const fakeFont = new TextEncoder().encode('wOF2xxxx');
    const queue = createAssetQueue(
        async (url, limit) => {
            limits.push(limit);
            return { status: 'downloaded', data: url.endsWith('/wrong.png') ? fakeFont : png };
        },
        new AbortController().signal,
        () => 0,
        { budget: 20, maxResource: 8 },
    );
    await queue.add(
        [
            { value: 'wrong.png', kind: 'image' },
            { value: 'wrong.png#duplicate', kind: 'image' },
            { value: 'right.png', kind: 'image' },
            'https://denied.invalid/no.png',
            'https://denied.invalid/no.png#duplicate',
        ],
        base,
    );
    await queue.drain();
    assert.deepEqual(limits, [8, 8]);
    assert.equal(queue.path('wrong.png', base, 'image'), undefined);
    assert.equal(queue.path('wrong.png', base, 'font'), undefined);
    const outcome = queue.result();
    assert.equal(outcome.assets.length, 1);
    assert.equal(outcome.unavailable, 2);
});

test('budget recovery retries only useful resources with a larger allowance', async () => {
    const reads: number[] = [];
    const queue = createAssetQueue(
        async (_url, limit) => {
            reads.push(limit);
            return limit < png.length ? { status: 'limit' } : { status: 'downloaded', data: png };
        },
        testController.signal,
        () => 0,
        { budget: 20, maxResource: 8 },
    );
    await queue.add(['orphan.png', 'needed.png', 'unused.png'], base);
    await queue.drain();
    await queue.recoverBudget((resolve, use) => {
        const path = resolve('needed.png', base, 'image');
        assert.ok(path);
        use(path);
    });
    assert.deepEqual(reads, [8, 6, 6, 8]);
    assert.deepEqual(
        queue.result().assets.map((asset) => asset.href),
        ['images/image_2.png'],
    );
});

test('budget recovery reclaims dependencies after a failed retry', async () => {
    const reads: number[] = [];
    const image = new Uint8Array(10);
    image.set(png);
    const large = new Uint8Array(12);
    large.set(png);
    const queue = createAssetQueue(
        async (url, limit) => {
            reads.push(limit);
            if (url.endsWith('/broken.png'))
                return { status: limit < 10 ? 'limit' : 'unavailable' };
            const data = url.endsWith('/needed.png') ? large : image;
            return data.length > limit ? { status: 'limit' } : { status: 'downloaded', data };
        },
        testController.signal,
        () => 0,
        { budget: 40, maxResource: 12 },
    );
    const urls = ['orphan.png', 'dependent.png', 'kept.png', 'broken.png', 'needed.png'];
    await queue.add(urls, base);
    await queue.drain();

    let scans = 0;
    await queue.recoverBudget((resolve, use) => {
        scans++;
        const broken = resolve('broken.png', base, 'image');
        if (broken) {
            use(broken);
            const dependent = resolve('dependent.png', base, 'image');
            if (dependent) use(dependent);
        }
        for (const name of ['kept.png', 'needed.png']) {
            const path = resolve(name, base, 'image');
            if (path) use(path);
        }
    });

    assert.equal(scans, 2);
    assert.deepEqual(reads, [12, 12, 10, 5, 5, 10, 10, 12]);
    assert.deepEqual(
        queue.result().assets.map((asset) => asset.href),
        ['images/image_3.png', 'images/image_5.png'],
    );
    assert.equal(queue.path('needed.png', base, 'image'), '../images/image_5.png');
});

for (const settled of [false, true]) {
    test('a later font reference restores a mismatched resource, settled=' + settled, async () => {
        const gate = Promise.withResolvers<void>();
        const cooling = Promise.withResolvers<void>();
        let fetches = 0;
        const queue = createAssetQueue(
            async () => {
                fetches++;
                await gate.promise;
                return { status: 'downloaded', data: new TextEncoder().encode('wOF2xxxx') };
            },
            testController.signal,
            () => {
                cooling.resolve();
                return 0;
            },
        );
        await queue.add([{ value: 'shared', kind: 'image' }], base);
        if (settled) {
            gate.resolve();
            await cooling.promise;
        }
        await queue.add(
            [
                { value: 'shared', kind: 'font' },
                { value: 'shared', kind: 'font' },
            ],
            base,
        );
        gate.resolve();
        await queue.drain();
        assert.equal(fetches, settled ? 2 : 1);
        assert.equal(queue.path('shared', base, 'font'), '../images/image_1.woff2');
        assert.equal(queue.path('shared', base, 'image'), undefined);
        assert.equal(queue.result().unavailable, 1);
    });
}

test('a decoration on an oversized image cannot crowd out a required illustration', async () => {
    const queue = createAssetQueue(
        async (url, limit) => {
            if (url.endsWith('/oversized') || limit < png.length) return { status: 'limit' };
            return { status: 'downloaded', data: png };
        },
        testController.signal,
        () => 0,
        { budget: 20, maxResource: 8 },
    );
    await queue.add(['decoration', 'oversized', 'illustration'], base);
    await queue.drain();
    await queue.recoverBudget((resolve, use) => {
        const image = resolve('oversized', base);
        if (image) {
            use(image);
            const decoration = resolve('decoration', base);
            if (decoration) use(decoration);
        }
        const illustration = resolve('illustration', base);
        if (illustration) use(illustration);
    });
    assert.equal(queue.path('illustration', base), '../images/image_3.png');
});

test('restoring a budget-limited image restores its own decoration', async () => {
    const large = new Uint8Array(13);
    large.set(png);
    const queue = createAssetQueue(
        async (url, limit) => {
            const data = url.endsWith('/image') ? large : png;
            return data.length > limit ? { status: 'limit' } : { status: 'downloaded', data };
        },
        testController.signal,
        () => 0,
        { budget: 32, maxResource: 16 },
    );
    await queue.add(['decoration', 'image'], base);
    await queue.drain();
    await queue.recoverBudget((resolve, use) => {
        const image = resolve('image', base);
        if (!image) return;
        use(image);
        const decoration = resolve('decoration', base);
        if (decoration) use(decoration);
    });
    assert.equal(queue.path('image', base), '../images/image_2.png');
    assert.equal(queue.path('decoration', base), '../images/image_1.png');
});

test('An already cancelled read rejects even when the response has no body', async () => {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(readBounded(new Response(null), 10, controller.signal), {
        name: 'AbortError',
    });
});

test('resource reservations include temporary transport memory', async () => {
    const limits: number[] = [];
    const queue = createAssetQueue(
        async (_url, limit) => {
            limits.push(limit);
            return limit >= png.length ? { status: 'downloaded', data: png } : { status: 'limit' };
        },
        new AbortController().signal,
        () => 0,
        { budget: 24, maxResource: 8, transferOverhead: 4 },
    );
    await queue.add(['first.png', 'second.png'], base);
    await queue.drain();
    assert.deepEqual(limits, [8, 6]);
    assert.equal(queue.result().assets.length, 1);
});

test('A resource exceeding its limit rejects without waiting for stream cancellation', async () => {
    const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
        start(controller) {
            controller.enqueue(new Uint8Array(8));
        },
        cancel: () => new Promise<void>(() => {}),
    });
    const signal = new AbortController().signal;
    await assert.rejects(readBounded(new Response(stream), 4, signal), /size limit/);
});

test('resource rate limits stop queued and future downloads', async () => {
    const seen: string[] = [];
    const queue = createAssetQueue(
        async (url) => {
            seen.push(url);
            return { status: 'rate-limited' };
        },
        new AbortController().signal,
        () => 0,
        { concurrency: 1 },
    );
    await queue.add(['first.png', 'second.png'], base);
    await queue.add(['third.png'], base);
    await queue.drain();
    assert.equal(seen.length, 1);
    assert.equal(queue.result().unavailable, 3);
    assert.equal(queue.result().rateLimited, true);
});

test('invalid resource concurrency fails immediately', () => {
    assert.throws(
        () =>
            createAssetQueue(
                async () => ({ status: 'unavailable' }),
                new AbortController().signal,
                () => 0,
                { concurrency: 0 },
            ),
        RangeError,
    );
});

test('HTTP throttling is reported without retrying resource requests', async () => {
    for (const status of [429, 503]) {
        let calls = 0;
        mockFetch(async () => {
            calls++;
            return new Response(null, { status });
        });
        const result = await downloadResource(base, 1024, new AbortController().signal);
        assert.deepEqual(result, { status: 'rate-limited' });
        assert.equal(calls, 1);
    }
});

test('released reservations fill unused slots before cooldown ends', async () => {
    const controller = new AbortController();
    cleanup.push(() => controller.abort());
    let started = 0;
    let releaseFirst!: () => void;
    const first = new Promise<void>((resolve) => {
        releaseFirst = resolve;
    });
    const queue = createAssetQueue(
        async () => {
            started++;
            if (started === 1) await first;
            return { status: 'downloaded', data: png };
        },
        controller.signal,
        () => 60000,
        { budget: 40, maxResource: 16, concurrency: 2 },
    );
    await queue.add(['first.png', 'second.png'], base);
    assert.equal(started, 1);
    releaseFirst();
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(started, 2);
    await queue.drain();
    assert.equal(queue.result().assets.length, 2);
}, 2000);

test('throttled recovery reports dependencies it can no longer restore', async () => {
    const image = new Uint8Array(21);
    image.set(png);
    const queue = createAssetQueue(
        async (url, limit) => {
            if (url.endsWith('/second.png'))
                return { status: limit < image.length ? 'limit' : 'rate-limited' };
            const data = url.endsWith('/first.png') ? image : png;
            return data.length > limit ? { status: 'limit' } : { status: 'downloaded', data };
        },
        testController.signal,
        () => 0,
        { budget: 64, maxResource: 32 },
    );
    const decorations = ['a.png', 'b.png', 'c.png'];
    await queue.add([...decorations, 'first.png', 'second.png'], base);
    await queue.drain();
    await queue.recoverBudget((resolve, use) => {
        const first = resolve('first.png', base);
        if (first) {
            use(first);
            for (const name of decorations) {
                const decoration = resolve(name, base);
                if (decoration) use(decoration);
            }
        }
        const second = resolve('second.png', base);
        if (second) use(second);
    });
    assert.equal(queue.path('first.png', base), '../images/image_4.png');
    assert.equal(queue.result().unavailable, 4);
    assert.equal(queue.result().rateLimited, true);
});

test('invalid response limits cancel the stream without retaining data', async () => {
    let cancelled = false;
    const response = new Response(
        new ReadableStream({
            cancel() {
                cancelled = true;
            },
        }),
    );
    await assert.rejects(readBounded(response, NaN, testController.signal), RangeError);
    assert.equal(cancelled, true);
});

test('resource downloads reject invalid limits and cancellation before fetching', async () => {
    const fetch = mockFetch(async () => {
        throw new Error('Unexpected network request');
    });
    for (const limit of [0, -1, NaN, Infinity, 1.5, resourceLimit + 1]) {
        assert.deepEqual(await downloadResource(base, limit, testController.signal), {
            status: 'limit',
        });
    }
    testController.abort();
    assert.deepEqual(await downloadResource(base, 1024, testController.signal), {
        status: 'cancelled',
    });
    assert.equal(fetch.mock.calls.length, 0);
});

test('resource diagnostics distinguish policy and download failures', async () => {
    const queue = createAssetQueue(
        async () => ({ status: 'timeout' }),
        testController.signal,
        () => 0,
    );
    await queue.add(['missing.png', 'https://example.com/blocked.png'], base);
    await queue.drain();
    assert.deepEqual(queue.result().failures, { policy: 1, timeout: 1 });
    assert.equal(queue.result().unavailable, 2);
});

test('resource queues reject invalid memory configuration', () => {
    for (const options of [
        { budget: NaN },
        { budget: -1 },
        { maxResource: 0 },
        { maxResource: resourceLimit + 1 },
        { transferOverhead: -1 },
        { transferOverhead: Infinity },
    ]) {
        assert.throws(
            () =>
                createAssetQueue(
                    async () => ({ status: 'unavailable' }),
                    testController.signal,
                    () => 0,
                    options,
                ),
            RangeError,
        );
    }
});

test('a successful CDN response preserves bytes and the complete query string', async () => {
    const url = 'https://res.weread.qq.com/wrepub/image?token=fixture&format=png';
    const fetch = mockFetch(async (address, options) => {
        assert.equal(address, url);
        assert.equal(options.credentials, 'omit');
        assert.equal(options.redirect, 'manual');
        const response = new Response(png);
        Object.defineProperty(response, 'url', { value: url });
        return response;
    });
    assert.deepEqual(await downloadResource(url, 1024, testController.signal), {
        status: 'downloaded',
        data: png,
    });
    assert.equal(fetch.mock.calls.length, 1);
});

test('resource redirects are reported without following the destination', async () => {
    const fetch = mockFetch(
        async () =>
            new Response(null, {
                status: 302,
                headers: { Location: 'https://example.com/blocked.png' },
            }),
    );
    assert.deepEqual(await downloadResource(base, 1024, testController.signal), {
        status: 'redirect',
    });
    assert.equal(fetch.mock.calls.length, 1);
});

test('settled resource results transfer ownership and release queue indexes', async () => {
    const queue = createAssetQueue(
        async () => ({ status: 'downloaded', data: png }),
        testController.signal,
        () => 0,
    );
    await queue.add(['one.png', 'two.png'], base);
    assert.throws(() => queue.takeResult(new Set()), /must settle/);
    await queue.drain();
    const path = queue.path('one.png', base);
    assert.ok(path);
    const output = queue.takeResult(new Set([path]));
    assert.equal(output.assets.length, 1);
    assert.deepEqual(output.assets[0]?.data, png);
    assert.equal(queue.path('one.png', base), undefined);
    assert.equal(queue.result().assets.length, 0);
});

test('budget recovery skips resources that already received the maximum possible allowance', async () => {
    let reads = 0;
    const queue = createAssetQueue(
        async () => {
            reads++;
            return { status: 'limit' };
        },
        testController.signal,
        () => 0,
        { budget: 12, maxResource: 8 },
    );
    await queue.add(['oversized.png'], base);
    await queue.drain();
    await queue.recoverBudget(() => {
        assert.fail('No additional resource budget can be recovered.');
    });
    assert.equal(reads, 1);
    assert.equal(queue.result().failures.limit, 1);
});
