import { ByteLimitError, readBoundedParts, wait } from '../io.ts';
import { languageTag } from '../text.ts';
import { buildContentParams, decodeContentShards, decodeStyleShard } from './protocol.ts';

export interface Chapter {
    chapterUid: string | number;
    title?: string;
    wordCount?: number | string;
    href?: string;
    file?: string;
    parentChapterUid?: string;
    sections?: { id: number; title: string }[];
}
export class ExportError extends Error {}
export class StopExportError extends ExportError {}

export interface Book {
    bookId: string;
    title: string;
    author: string;
    psvts: string;
    language?: string;
}

function record(value: unknown): Record<string, unknown> {
    return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function identifier(value: unknown) {
    return (typeof value === 'string' || typeof value === 'number') && value ? String(value) : '';
}

export function extractInitialState(html: string): unknown {
    const json = html.match(/window\.__INITIAL_STATE__\s*=\s*(\{[\s\S]*?\})\s*;\s*\(function/)?.[1];
    if (!json)
        throw new ExportError('WeRead did not provide book details. Refresh the reader and retry.');
    try {
        return JSON.parse(json);
    } catch {
        throw new ExportError(
            'WeRead returned invalid book details. Refresh the reader and retry.',
        );
    }
}

export function parseReaderState(state: unknown): Book {
    const reader = record(record(state).reader);
    const info = record(reader.bookInfo);
    const bookId = identifier(info.bookId);
    if (!bookId) throw new ExportError('Open a book in the WeRead reader and retry.');
    const language = languageTag(info.language ?? info.lang);
    return {
        bookId,
        ...(language ? { language } : {}),
        title: typeof info.title === 'string' && info.title ? info.title : bookId,
        author: typeof info.author === 'string' ? info.author : '',
        psvts: typeof reader.psvts === 'string' ? reader.psvts : '',
    };
}

export function normalizeCatalog(payload: unknown, bookId: string): Chapter[] {
    if (!payload || typeof payload !== 'object')
        throw new ExportError('Unexpected chapterInfos response format');
    const data = record(payload);
    const candidates: unknown[] = Array.isArray(payload)
        ? payload
        : Array.isArray(data.data)
          ? data.data
          : Array.isArray(data.books)
            ? data.books
            : [payload];
    for (const candidate of candidates) {
        const item = record(candidate);
        if ((identifier(item.bookId) || identifier(record(item.book).bookId)) !== bookId) continue;
        const chapters = item.updated ?? item.chapterInfos ?? item.chapters ?? [];
        if (!Array.isArray(chapters))
            throw new ExportError('Unexpected chapterInfos response format');
        const result: Chapter[] = [];
        for (const value of chapters) {
            const { chapterUid, title, wordCount, href, files, parentChapterUid } = record(value);
            if (
                !chapterUid ||
                (typeof chapterUid !== 'string' && typeof chapterUid !== 'number') ||
                (title !== undefined && typeof title !== 'string') ||
                (wordCount !== undefined &&
                    typeof wordCount !== 'number' &&
                    typeof wordCount !== 'string')
            )
                continue;
            const file = Array.isArray(files)
                ? files.find(
                      (path): path is string =>
                          typeof path === 'string' &&
                          /\.x?html$/i.test(path) &&
                          !/[\\:#?\p{Cc}]/u.test(path) &&
                          path.split('/').every((part) => part && part !== '.' && part !== '..'),
                  )
                : undefined;
            result.push({
                chapterUid,
                ...(title !== undefined ? { title } : {}),
                ...(wordCount !== undefined ? { wordCount } : {}),
                ...(typeof href === 'string' ? { href } : {}),
                ...(file ? { file } : {}),
                ...(typeof parentChapterUid === 'string' || typeof parentChapterUid === 'number'
                    ? { parentChapterUid: String(parentChapterUid) }
                    : {}),
            });
        }
        return result;
    }
    throw new ExportError(
        'WeRead did not return a catalog. Sign in and check that you can read this book, then retry.',
    );
}

function chapterId(value: string | number | undefined) {
    const raw = String(value ?? '').trim();
    const id = Number(raw);
    return /^\d+$/.test(raw) && Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

export function selectExportableChapters(chapters: Chapter[]) {
    const entries = new Map<number, Chapter>();
    for (const chapter of chapters) {
        const id = chapterId(chapter.chapterUid);
        if (id !== undefined && !entries.has(id) && chapter.title?.trim() !== '\u5c01\u9762')
            entries.set(id, chapter);
    }
    const parents = new Set(
        Array.from(entries.values(), ({ parentChapterUid }) => chapterId(parentChapterUid)),
    );
    const sections = new Set<number>();
    for (const [id, chapter] of entries) {
        if (
            parents.has(id) &&
            !chapter.href?.trim() &&
            !chapter.file &&
            !(Number(chapter.wordCount) > 0)
        )
            sections.add(id);
    }
    const result: Chapter[] = [];
    for (const [id, chapter] of entries) {
        if (sections.has(id)) continue;
        const path: NonNullable<Chapter['sections']> = [];
        const visited = new Set([id]);
        let parent = chapterId(chapter.parentChapterUid);
        while (
            parent !== undefined &&
            sections.has(parent) &&
            !visited.has(parent) &&
            visited.size < 64
        ) {
            visited.add(parent);
            const section = entries.get(parent);
            if (section?.title?.trim()) path.unshift({ id: parent, title: section.title });
            parent = chapterId(section?.parentChapterUid);
        }
        const { parentChapterUid: _parent, ...rest } = chapter;
        result.push({
            ...rest,
            ...(parent !== undefined && !visited.has(parent) && entries.has(parent)
                ? { parentChapterUid: String(parent) }
                : {}),
            ...(path.length ? { sections: path } : {}),
        });
    }
    return result;
}

class ShardError extends Error {
    kind: 'empty' | 'auth';
    constructor(message: string, kind: 'empty' | 'auth') {
        super(message);
        this.kind = kind;
    }
}

export function createWeReadClient(
    signal: AbortSignal,
    requestTimeoutMs: number,
    retryDelays: number[],
    shardDelay: () => number,
) {
    const decoder = new TextDecoder();
    let readerUrl: string | undefined;
    let refreshedAt = 0;

    async function request(url: string, body?: object) {
        signal.throwIfAborted();
        const deadline = AbortSignal.timeout(requestTimeoutMs);
        const requestSignal = AbortSignal.any([signal, deadline]);
        const options: RequestInit = { credentials: 'same-origin', signal: requestSignal };
        if (body) {
            options.method = 'POST';
            options.headers = { 'Content-Type': 'application/json;charset=UTF-8' };
            options.body = JSON.stringify(body);
        }
        try {
            const response = await fetch(url, options);
            if (!response.ok) {
                void response.body?.cancel().catch(() => {});
                if (response.status === 401)
                    throw new StopExportError(
                        'Your WeRead session expired. Sign in again, then retry.',
                    );
                if (response.status === 403)
                    throw new StopExportError(
                        'WeRead denied access. Check that you can read this book.',
                    );

                if (response.status === 429 || response.status === 503) {
                    const retryAfter = response.headers.get('Retry-After');
                    const seconds =
                        retryAfter && /^\d+$/.test(retryAfter)
                            ? Number(retryAfter)
                            : retryAfter
                              ? Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000)
                              : NaN;
                    const delay =
                        Number.isSafeInteger(seconds) && seconds > 0
                            ? 'Wait at least ' + seconds + ' seconds before retrying.'
                            : 'Wait a few minutes before retrying.';
                    throw new StopExportError(
                        'WeRead is temporarily unavailable or limiting requests (HTTP ' +
                            response.status +
                            '). ' +
                            delay,
                    );
                }
                throw new ExportError('WeRead request failed with HTTP ' + response.status + '.');
            }
            const { chunks } = await readBoundedParts(response, 16 * 1024 * 1024, requestSignal);
            return chunks
                .map((chunk, index) => decoder.decode(chunk, { stream: index < chunks.length - 1 }))
                .join('');
        } catch (error) {
            signal.throwIfAborted();
            if (error instanceof ByteLimitError)
                throw new ExportError('The WeRead response exceeded the size limit.');
            if (error instanceof ExportError) throw error;
            if (deadline.aborted)
                throw new ExportError(
                    'WeRead did not respond in time. Choose Retry download to try again.',
                );
            throw new ExportError('Could not reach WeRead. Check your connection and retry.');
        }
    }

    async function shard(path: string, body: object) {
        const text = await request(path, body);
        if (text === '{}') throw new ShardError('returned an empty response', 'empty');
        if (text.includes('"errcode"')) {
            let code = '';
            try {
                code = identifier(record(JSON.parse(text)).errcode);
            } catch {}
            if (code === '-2012') throw new ShardError('Session expired (-2012)', 'auth');
            throw new ExportError(
                'WeRead rejected the chapter request' +
                    (/^-?\d+$/.test(code) ? ' (' + code + ')' : '') +
                    '.',
            );
        }
        return text;
    }

    async function reader(url: string) {
        const book = parseReaderState(extractInitialState(await request(url)));
        readerUrl = url;
        refreshedAt = Date.now();
        return book;
    }

    async function refresh(book: Book) {
        if (!readerUrl) return;
        refreshedAt = Date.now();
        try {
            const fresh = await reader(readerUrl);
            if (fresh.bookId === book.bookId && fresh.psvts) book.psvts = fresh.psvts;
        } catch (error) {
            signal.throwIfAborted();
            if (error instanceof StopExportError) throw error;
        }
    }

    async function chapterShard(path: string, book: Book, chapter: Chapter) {
        let failure: ShardError | undefined;
        for (const delay of [0, ...retryDelays]) {
            if (failure) {
                await wait(delay, signal);
                try {
                    await request('/web/login/renewal', { rq: '%2Fweb%2Fbook%2Fread', ql: false });
                } catch (error) {
                    signal.throwIfAborted();
                    if (error instanceof StopExportError) throw error;
                }
                await refresh(book);
            }
            try {
                const text = await shard(path, params(book, chapter));
                if (!text) throw new ShardError('returned an empty response', 'empty');
                return text;
            } catch (error) {
                if (!(error instanceof ShardError)) throw error;
                failure = error;
            }
        }
        if (failure?.kind === 'auth')
            throw new ExportError(
                path + ' ' + failure.message + '. Refresh the page and sign in again.',
            );
        throw new ExportError(
            path +
                ' returned an empty response after ' +
                retryDelays.length +
                ' retries. Your session may have expired or WeRead may be limiting requests. Refresh the page, sign in again, and retry in a few minutes.',
        );
    }

    function params(book: Book, chapter: Chapter, style = false) {
        return buildContentParams({
            bookId: book.bookId,
            chapterUid: chapter.chapterUid,
            psvts: book.psvts,
            now: Date.now(),
            random: Math.random(),
            style,
        });
    }

    return {
        reader,
        async catalog(bookId: string) {
            const text = await request('/web/book/chapterInfos', { bookIds: [bookId] });
            let payload: unknown;
            try {
                payload = JSON.parse(text);
            } catch {
                throw new ExportError(
                    'Could not parse the chapterInfos response. Refresh the reader page and try again.',
                );
            }
            return selectExportableChapters(normalizeCatalog(payload, bookId));
        },
        async chapter(book: Book, chapter: Chapter) {
            if (Date.now() - refreshedAt >= 60000) await refresh(book);
            const first = await chapterShard('/web/book/chapter/e_0', book, chapter);
            if (first.startsWith('{') && first.includes('"bookId"'))
                throw new ExportError('Export is unavailable for TXT-format web novels.');
            await wait(shardDelay(), signal);
            const second = await chapterShard('/web/book/chapter/e_1', book, chapter);
            await wait(shardDelay(), signal);
            const last = await chapterShard('/web/book/chapter/e_3', book, chapter);
            try {
                return decodeContentShards(first, second, last);
            } catch {
                throw new ExportError('WeRead returned invalid chapter data. Retry the download.');
            }
        },
        async css(book: Book, chapter: Chapter) {
            let text: string;
            try {
                text = await shard('/web/book/chapter/e_2', params(book, chapter, true));
            } catch (error) {
                signal.throwIfAborted();
                if (error instanceof StopExportError) throw error;
                if (error instanceof ShardError) refreshedAt = 0;
                return { status: 'request' } as const;
            }
            try {
                return { status: 'ok', css: decodeStyleShard(text).trim() } as const;
            } catch {
                return { status: 'decode' } as const;
            }
        },
    };
}
