import assert from 'node:assert/strict';
import { jest, test } from 'bun:test';
import { imageSource } from '../../src/resource.ts';
import { authorizedFetch, isReaderSender } from '../../src/safari/authorization.ts';
import { createResourceMessages, fetchResourceByMessage } from '../../src/safari/messages.ts';
import { createTransferBudget } from '../../src/safari/budget.ts';
import { chunkSize, transferOverhead, transferTimeout } from '../../src/safari/transfer.ts';

const url = 'https://res.weread.qq.com/wrepub/image?token=fixture';

test('original CDN src takes precedence over a conflicting deferred source', () => {
    const base = 'https://bookexport.invalid/Text/chapter.xhtml';
    assert.equal(imageSource(url, 'https://res.weread.qq.com/other', base), url);
    assert.equal(
        imageSource('../image.png', '//res.weread.qq.com/image?q=2', base),
        'https://res.weread.qq.com/image?q=2',
    );
    assert.equal(imageSource('../image.png', 'https://example.com/other', base), '../image.png');
});

test('relative deferred images resolve against an approved chapter base', () => {
    const base = 'https://res.weread.qq.com/books/Text/chapter.xhtml';
    const deferred = '../Images/figure.png?token=fixture';
    const source = 'https://res.weread.qq.com/books/Images/figure.png?token=fixture';
    assert.equal(imageSource('', deferred, base), source);
    assert.equal(imageSource('placeholder.png', deferred, base), source);
    assert.equal(imageSource(url, deferred, base), url);
    assert.equal(imageSource('local.png', '#figure', base), 'local.png');
    assert.equal(imageSource('local.png', 'http://res.weread.qq.com/image.png', base), 'local.png');
    assert.equal(
        imageSource('local.png', deferred, 'https://bookexport.invalid/Text/chapter.xhtml'),
        'local.png',
    );
});

test('responsive image candidates preserve signed queries and reject unsafe origins', () => {
    const base = 'https://res.weread.qq.com/books/Text/chapter.xhtml';
    const candidate = 'https://res.weread.qq.com/books/Images/figure.png?token=a,b';
    assert.equal(
        imageSource('', '', base, ['https://example.com/a.png 1x, ' + candidate + ' 2x']),
        candidate,
    );
    assert.equal(imageSource(url, '', base, [candidate + ' 2x']), url);
    assert.equal(
        imageSource('', '', base, ['data:image/png;base64,AAAA 1x, ../Images/b.png 2x']),
        'https://res.weread.qq.com/books/Images/b.png',
    );
    assert.equal(
        imageSource('', '', base, ['../Images/a.png invalid, ../Images/b.png 2x']),
        'https://res.weread.qq.com/books/Images/b.png',
    );
    assert.equal(imageSource('', '', base, ['https://example.com/a.png 1x']), '');
});

test('resource authorization requires the reader and matching extension identity', () => {
    const sender = { id: 'extension', url: 'https://weread.qq.com/web/reader/42', frameId: 0 };
    assert.equal(isReaderSender(sender, 'extension'), true);
    assert.equal(isReaderSender({ ...sender, frameId: 1 }, 'extension'), false);
    assert.equal(isReaderSender({ ...sender, id: 'other' }, 'extension'), false);
    assert.equal(isReaderSender({ ...sender, url: 'https://weread.qq.com/' }, 'extension'), false);
});

test('missing resource permission prevents fetch and identifies the exact origin', async () => {
    let calls = 0;
    const fetchAsset = authorizedFetch(
        async ({ origins }) => {
            assert.deepEqual(origins, ['https://res.weread.qq.com/*']);
            return false;
        },
        async () => {
            calls++;
            return { status: 'unavailable' };
        },
    );
    assert.deepEqual(await fetchAsset(url, 100, new AbortController().signal), {
        status: 'permission',
    });
    assert.equal(calls, 0);
});

test('resource messages transfer bounded chunks without a separate header request', async () => {
    const data = Uint8Array.from({ length: chunkSize + 7 }, (_, i) => i % 251);
    const handle = createResourceMessages(async () => ({ status: 'downloaded', data }));
    let chunks = 0;
    let calls = 0;
    const result = await fetchResourceByMessage(
        async (message) => {
            calls++;
            const reply = await handle(message, 'tab');
            if (reply && typeof reply === 'object' && 'chunk' in reply) {
                assert.ok(typeof reply.chunk === 'string');
                assert.ok(reply.chunk.length <= Math.ceil(chunkSize / 3) * 4);
                chunks++;
            }
            return reply;
        },
        url,
        data.length,
        new AbortController().signal,
    );
    assert.deepEqual(result, { status: 'downloaded', data });
    assert.equal(chunks, 2);
    assert.equal(calls, 2);
});

test('resource messages preserves resource failures and does not retry', async () => {
    let calls = 0;
    const handle = createResourceMessages(async () => {
        calls++;
        return { status: 'rate-limited' };
    });
    const result = await fetchResourceByMessage(
        (message) => handle(message, 'tab'),
        url,
        100,
        new AbortController().signal,
    );
    assert.deepEqual(result, { status: 'rate-limited' });
    assert.equal(calls, 1);
});

test('cancellation aborts a request reply background transfer', async () => {
    const controller = new AbortController();
    const started = Promise.withResolvers<AbortSignal>();
    const handle = createResourceMessages(async (_url, _limit, signal) => {
        started.resolve(signal);
        return new Promise((resolve) =>
            signal.addEventListener('abort', () => resolve({ status: 'cancelled' }), {
                once: true,
            }),
        );
    });
    const result = fetchResourceByMessage(
        (message) => handle(message, 'tab'),
        url,
        100,
        controller.signal,
    );
    const backgroundSignal = await started.promise;
    controller.abort();
    await assert.rejects(result, { name: 'AbortError' });
    assert.equal(backgroundSignal.aborted, true);
});

test('a different reader cannot pull or cancel another reader session', async () => {
    const data = new Uint8Array(chunkSize + 3);
    data.set([1, 2, 3], chunkSize);
    const handle = createResourceMessages(async () => ({ status: 'downloaded', data }));
    const id = crypto.randomUUID();
    assert.deepEqual(await handle({ action: 'start', id, url, limit: data.length }, 'first'), {
        status: 'downloaded',
        size: data.length,
        offset: 0,
        chunk: data.subarray(0, chunkSize).toBase64(),
    });
    const next = { action: 'next', id, offset: chunkSize };
    assert.deepEqual(await handle(next, 'second'), { status: 'policy' });
    assert.deepEqual(await handle({ action: 'cancel', id }, 'second'), { status: 'policy' });
    assert.deepEqual(await handle(next, 'first'), {
        offset: chunkSize,
        chunk: 'AQID',
    });
});

test('request reply rejects malformed headers and cancels the session', async () => {
    let cancelled = false;
    const result = await fetchResourceByMessage(
        async (message) => {
            if (message && typeof message === 'object' && 'action' in message) {
                if (message.action === 'cancel') cancelled = true;
                else return { status: 'downloaded', size: 101 };
            }
            return { status: 'cancelled' };
        },
        url,
        100,
        new AbortController().signal,
    );
    assert.deepEqual(result, { status: 'unavailable' });
    assert.equal(cancelled, true);
});

test('request reply rejects malformed chunks and releases the server session', async () => {
    const handle = createResourceMessages(async () => ({
        status: 'downloaded',
        data: new Uint8Array([1, 2, 3]),
    }));
    const result = await fetchResourceByMessage(
        async (message) => {
            const reply = await handle(message, 'reader');
            if (reply && typeof reply === 'object' && 'chunk' in reply)
                return { ...reply, chunk: '!!!!' };
            return reply;
        },
        url,
        100,
        new AbortController().signal,
    );
    assert.deepEqual(result, { status: 'unavailable' });
});

test('cancelled message transfers retain shared reservations until the fetch settles', async () => {
    const budget = createTransferBudget(transferOverhead + 200, 1);
    const settled = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const handle = createResourceMessages(async () => {
        started.resolve();
        await settled.promise;
        return { status: 'cancelled' };
    }, budget);
    const id = crypto.randomUUID();
    const task = handle({ action: 'start', id, url, limit: 100 }, 'reader');
    await started.promise;
    await handle({ action: 'cancel', id }, 'reader');
    assert.equal(budget.reserve(100), undefined);
    settled.resolve();
    await task;
    const release = budget.reserve(100);
    assert.ok(release);
    release();
});

test('resource messages time out and cancel a stalled fetch', async () => {
    jest.useFakeTimers();
    try {
        let backgroundSignal: AbortSignal | undefined;
        const handle = createResourceMessages(async (_url, _limit, signal) => {
            backgroundSignal = signal;
            return new Promise((resolve) =>
                signal.addEventListener('abort', () => resolve({ status: 'cancelled' }), {
                    once: true,
                }),
            );
        });
        const result = fetchResourceByMessage(
            (message) => handle(message, 'reader'),
            url,
            100,
            new AbortController().signal,
        );
        await Promise.resolve();
        jest.advanceTimersByTime(transferTimeout);
        assert.deepEqual(await result, { status: 'timeout' });
        assert.equal(backgroundSignal?.aborted, true);
    } finally {
        jest.useRealTimers();
    }
});

test('invalid limits and an already cancelled request never send a message', async () => {
    let calls = 0;
    const send = async () => {
        calls++;
    };
    const controller = new AbortController();
    assert.deepEqual(await fetchResourceByMessage(send, url, 0, controller.signal), {
        status: 'limit',
    });
    controller.abort();
    await assert.rejects(fetchResourceByMessage(send, url, 100, controller.signal), {
        name: 'AbortError',
    });
    assert.equal(calls, 0);
});

test('resource message failures do not leave a pending download', async () => {
    const result = await fetchResourceByMessage(
        async () => {
            throw new Error('Background disconnected.');
        },
        url,
        100,
        new AbortController().signal,
    );
    assert.deepEqual(result, { status: 'unavailable' });
});

test('resource messages reject repeated chunk offsets', async () => {
    const data = new Uint8Array(chunkSize + 1);
    const handle = createResourceMessages(async () => ({ status: 'downloaded', data }));
    const result = await fetchResourceByMessage(
        async (message) => {
            const reply = await handle(message, 'reader');
            if (reply && typeof reply === 'object' && 'offset' in reply && reply.offset !== 0)
                return { ...reply, offset: 0 };
            return reply;
        },
        url,
        data.length,
        new AbortController().signal,
    );
    assert.deepEqual(result, { status: 'unavailable' });
});

test('small and empty resources finish in one message and release the reservation', async () => {
    for (const data of [new Uint8Array(), new Uint8Array([1, 2, 3])]) {
        const budget = createTransferBudget(transferOverhead + 200, 1);
        const handle = createResourceMessages(async () => ({ status: 'downloaded', data }), budget);
        let calls = 0;
        const result = await fetchResourceByMessage(
            (message) => {
                calls++;
                return handle(message, 'reader');
            },
            url,
            100,
            new AbortController().signal,
        );
        assert.deepEqual(result, { status: 'downloaded', data });
        assert.equal(calls, 1);
        const release = budget.reserve(100);
        assert.ok(release);
        release();
    }
});

test('concurrent readers wait for shared transfer capacity and preserve their bytes', async () => {
    const budget = createTransferBudget(transferOverhead + 200, 1);
    const gate = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const calls: string[] = [];
    const handle = createResourceMessages(async (address) => {
        calls.push(address);
        if (calls.length === 1) {
            started.resolve();
            await gate.promise;
        }
        return { status: 'downloaded', data: new Uint8Array([calls.length]) };
    }, budget);
    const signal = new AbortController().signal;
    const first = fetchResourceByMessage((message) => handle(message, 'first'), url, 100, signal);
    await started.promise;
    const other = url + '&other=1';
    const second = fetchResourceByMessage(
        (message) => handle(message, 'second'),
        other,
        100,
        signal,
    );
    assert.deepEqual(calls, [url]);
    gate.resolve();
    assert.deepEqual(await first, { status: 'downloaded', data: new Uint8Array([1]) });
    assert.deepEqual(await second, { status: 'downloaded', data: new Uint8Array([2]) });
    assert.deepEqual(calls, [url, other]);
});

test('cancelled waiting readers never issue a resource fetch', async () => {
    const budget = createTransferBudget(transferOverhead + 200, 1);
    const release = budget.reserve(100);
    assert.ok(release);
    let calls = 0;
    const handle = createResourceMessages(async () => {
        calls++;
        return { status: 'unavailable' };
    }, budget);
    const controller = new AbortController();
    const task = fetchResourceByMessage(
        (message) => handle(message, 'reader'),
        url,
        100,
        controller.signal,
    );
    controller.abort();
    await assert.rejects(task, { name: 'AbortError' });
    release();
    assert.equal(calls, 0);
    const next = budget.reserve(100);
    assert.ok(next);
    next();
});
