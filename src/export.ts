import { rewriteCss, type ResolveResource } from './epub/css.ts';
import { createAssetQueue } from './assets.ts';
import {
    buildEpub,
    completeChapterStyles,
    sanitizeFilename,
    type EpubChapter,
} from './epub/builder.ts';
import {
    chapterIndex,
    chapterResources,
    parseChapter,
    rewriteChapterLinks,
    type ChapterDocument,
} from './epub/document.ts';
import { resourceURL, type FetchAsset, type ResourceReference } from './resource.ts';
import { wait, yieldTask } from './io.ts';
import { createWeReadClient, ExportError, StopExportError } from './weread/client.ts';

type Stage =
    | 'idle'
    | 'preparing'
    | 'chapters'
    | 'images'
    | 'packaging'
    | 'completed'
    | 'cancelled'
    | 'failed';
type State = { stage: Stage; message: string; warning?: string };

export type ExportView = {
    stage: Stage | 'cancelling';
    running: boolean;
    disabled: boolean;
    done: number;
    total: number;
    message: string;
    warning: string;
};

interface Options {
    win: { location: Pick<Location, 'href' | 'pathname'> };
    onStateChange?: () => void;
    chapterDelayMs?: () => number;
    shardDelayMs?: () => number;
    resourceDelayMs?: () => number;
    resourceConcurrency?: number;
    resourceTransferOverhead?: number;
    emptyRetryDelaysMs?: number[];
    requestTimeoutMs?: number;
    fetchAsset?: FetchAsset;
}

// Run the same rewrite used for packaging so rejected CSS declarations and
// removed elements cannot reserve bytes. Preserve rejected references for warnings.
function discoverResources(
    base: string,
    rewrite: (resolve: ResolveResource, use: (path: string) => void) => void,
) {
    const candidates = new Map<string, ResourceReference>();
    const paths = new Map<string, string>();
    const references: ResourceReference[] = [];
    rewrite(
        (value, kind) => {
            const url = resourceURL(value, base);
            if (!url) {
                references.push({ value, kind });
                return;
            }
            const key = (kind ?? '') + ':' + url;
            const existing = paths.get(key);
            if (existing) return existing;
            const path = '../candidate/' + paths.size;
            paths.set(key, path);
            candidates.set(path, { value: url, kind });
            return path;
        },
        (path) => {
            const reference = candidates.get(path);
            if (reference) {
                candidates.delete(path);
                references.push(reference);
            }
        },
    );
    return references;
}

export function createEbookExport({
    win,
    onStateChange = () => {},
    chapterDelayMs = () => 2000 + Math.floor(Math.random() * 2000),
    shardDelayMs = () => 200 + Math.floor(Math.random() * 200),
    resourceDelayMs = () => 300 + Math.floor(Math.random() * 200),
    resourceConcurrency = 4,
    resourceTransferOverhead = 0,
    emptyRetryDelaysMs = [3000, 8000],
    requestTimeoutMs = 20000,
    fetchAsset = async () => ({ status: 'unavailable' }),
}: Options) {
    if (!Number.isSafeInteger(resourceConcurrency) || resourceConcurrency < 1)
        throw new RangeError('Resource concurrency must be a positive integer.');
    let state: State = { stage: 'idle', message: '' };
    let controller: AbortController | undefined;
    let done = 0;
    let total = 0;
    const available = () => win.location.pathname.startsWith('/web/reader/');

    function update(next: State) {
        state = next;
        onStateChange();
    }

    function viewState(): ExportView {
        const running = controller !== undefined;
        const stage = controller?.signal.aborted ? 'cancelling' : state.stage;
        const message = stage === 'cancelling' ? 'Cancelling download…' : state.message;
        return {
            stage,
            running,
            disabled: stage === 'cancelling' || !available(),
            done,
            total,
            message,
            warning: state.warning ?? '',
        };
    }

    async function run(job: AbortController) {
        const { signal } = job;
        const readerUrl = win.location.href;
        const client = createWeReadClient(
            signal,
            requestTimeoutMs,
            emptyRetryDelaysMs,
            shardDelayMs,
        );
        const queue = createAssetQueue(fetchAsset, signal, resourceDelayMs, {
            concurrency: resourceConcurrency,
            transferOverhead: resourceTransferOverhead,
        });
        let result: State;
        done = 0;
        total = 0;
        update({ stage: 'preparing', message: 'Preparing download…' });

        try {
            const book = await client.reader(readerUrl);
            if (!book.psvts)
                throw new ExportError('Sign in to WeRead, refresh the reader page, and retry.');
            const catalog = await client.catalog(book.bookId);
            if (!catalog.length) throw new ExportError('No chapters are available to export.');
            const chapters: ChapterDocument[] = [];
            let serializer: XMLSerializer | undefined;
            const parentIndices = new Map<string, number>();
            let retainedText = 0;
            const stylesheetIndices = new Map<string, number>();
            const chapterStyles: (number | undefined)[] = [];
            const chaptersWithResources = new Set<number>();
            let previousStyle: { source: string; base: string; index: number } | undefined;
            total = catalog.length;
            update({ stage: 'chapters', message: 'Downloading chapters' });
            for (const chapter of catalog) {
                signal.throwIfAborted();
                if (done > 0) {
                    await wait(chapterDelayMs(), signal);
                    try {
                        const fresh = await client.reader(readerUrl);
                        if (fresh.bookId === book.bookId && fresh.psvts) book.psvts = fresh.psvts;
                    } catch (error) {
                        signal.throwIfAborted();
                        if (error instanceof StopExportError) throw error;
                    }
                }
                const source = await client.chapter(book, chapter);
                serializer ??= new XMLSerializer();
                const { body, ...parsed } = parseChapter(
                    source,
                    readerUrl,
                    chapter.href,
                    chapter.file,
                );
                if (
                    Number(chapter.wordCount) > 0 &&
                    !body.textContent.trim() &&
                    !body.querySelector('img, svg, math')
                )
                    throw new ExportError(
                        'A chapter has no exportable content. Refresh the reader and retry.',
                    );

                const markup = serializer.serializeToString(body);
                retainedText += (markup.length + parsed.embeddedCss.length) * 2;
                if (retainedText > 96 * 1024 * 1024)
                    throw new ExportError('The book text exceeds the export size limit.');
                chapters.push({
                    ...parsed,
                    title: chapter.title || String(chapter.chapterUid),
                    markup,
                    anchors: new Set([
                        body.id,
                        ...Array.from(body.querySelectorAll('[id]'), (node) => node.id),
                    ]),
                });
                parentIndices.set(String(Number(chapter.chapterUid)), done);
                const references = discoverResources(parsed.base, (resolve, use) =>
                    chapterResources(body, parsed.embeddedCss, resolve, use),
                );
                if (references.length) chaptersWithResources.add(chapters.length - 1);
                const [, style] = await Promise.all([
                    queue.add(references, parsed.base),
                    wait(shardDelayMs(), signal).then(() => client.css(book, chapter)),
                ]);
                if (style.status !== 'ok') {
                    chapterStyles.push(undefined);
                    done = chapters.length;
                    onStateChange();
                    continue;
                }
                if (previousStyle?.source === style.css && previousStyle.base === parsed.base) {
                    chapterStyles.push(previousStyle.index);
                    done = chapters.length;
                    onStateChange();
                    continue;
                }
                // Normalize against this chapter before sharing a stylesheet. Identical
                // relative URLs can identify different resources in different chapters.
                const styleReferences: ResourceReference[] = [];
                const css = rewriteCss(
                    style.css,
                    (value, kind) => {
                        const url = resourceURL(value, parsed.base);
                        if (!url) styleReferences.push({ value, kind });
                        return url;
                    },
                    false,
                    (value, kind) => styleReferences.push({ value, kind }),
                );
                await queue.add(styleReferences, parsed.base);
                let index = stylesheetIndices.get(css);
                if (index === undefined) {
                    retainedText += css.length * 2;
                    if (retainedText > 96 * 1024 * 1024)
                        throw new ExportError('The book text exceeds the export size limit.');
                    index = stylesheetIndices.size;
                    stylesheetIndices.set(css, index);
                }
                chapterStyles.push(index);
                previousStyle =
                    style.css.length <= 64 * 1024
                        ? { source: style.css, base: parsed.base, index }
                        : undefined;
                done = chapters.length;
                onStateChange();
            }

            previousStyle = undefined;
            const { fallbackStyle, stylesheetMissing } = completeChapterStyles(
                stylesheetIndices,
                chapterStyles,
            );
            await yieldTask(signal);
            signal.throwIfAborted();
            update({ stage: 'images', message: 'Finishing resource downloads…' });
            await queue.drain();
            signal.throwIfAborted();

            const parser = new DOMParser();
            function readBody(chapter: ChapterDocument) {
                const body = parser.parseFromString(
                    chapter.markup,
                    'application/xhtml+xml',
                ).documentElement;
                if (body.localName !== 'body') throw new Error('Could not prepare chapter XHTML.');
                return body;
            }
            await queue.recoverBudget(async (resolve, use) => {
                for (const index of chaptersWithResources) {
                    signal.throwIfAborted();
                    const bodyChapter = chapters[index]!;
                    const body = readBody(bodyChapter);
                    chapterResources(
                        body,
                        bodyChapter.embeddedCss,
                        (value, kind) => resolve(value, bodyChapter.base, kind),
                        use,
                    );
                    if (index % 16 === 0) await yieldTask(signal);
                }
                for (const [css, index] of stylesheetIndices) {
                    signal.throwIfAborted();
                    rewriteCss(css, (value, kind) => resolve(value, readerUrl, kind), false, use);
                    if (index % 16 === 15) await yieldTask(signal);
                }
            });
            update({ stage: 'packaging', message: 'Packaging EPUB…' });
            const outputSerializer = serializer ?? new XMLSerializer();
            const documents = chapterIndex(chapters);
            const completed: EpubChapter[] = [];
            const usedPaths = new Set<string>();
            const use = (path: string) => usedPaths.add(path);
            for (const [index, chapter] of chapters.entries()) {
                signal.throwIfAborted();
                const body = readBody(chapter);
                const embeddedCss = chapterResources(
                    body,
                    chapter.embeddedCss,
                    (value, kind) => queue.path(value, chapter.base, kind),
                    use,
                );
                rewriteChapterLinks(body, index, chapters, documents);
                const attributes = Object.fromEntries(
                    Array.from(body.attributes, ({ name, value }) => [name, value]),
                );
                const hasHeading = Array.from(body.querySelectorAll('h1, h2, h3, h4, h5, h6')).some(
                    (heading) => heading.textContent.trim() === chapter.title.trim(),
                );
                const source = Array.from(body.childNodes, (node) =>
                    outputSerializer.serializeToString(node),
                ).join('');
                const parent = parentIndices.get(String(catalog[index]?.parentChapterUid ?? ''));
                completed.push({
                    title: chapter.title,
                    source,
                    stylesheet: chapterStyles[index] ?? fallbackStyle,
                    properties: chapter.properties,
                    embeddedCss,
                    attributes,
                    hasHeading,
                    ...(chapter.language ? { language: chapter.language } : {}),
                    ...(parent !== undefined && parent < index ? { parent } : {}),
                    ...(catalog[index]?.sections ? { sections: catalog[index].sections } : {}),
                });
                chapter.markup = '';
                if (index % 16 === 0) await yieldTask(signal);
            }
            const stylesheets: string[] = [];
            for (const [css, index] of stylesheetIndices) {
                signal.throwIfAborted();
                stylesheets.push(
                    rewriteCss(
                        css,
                        (value, kind) => queue.path(value, readerUrl, kind),
                        false,
                        use,
                    ),
                );
                if (index % 16 === 15) await yieldTask(signal);
            }
            const { assets, unavailable, omitted, rateLimited } = queue.result(usedPaths);
            queue.discardUnused(usedPaths);
            const chapterLanguages = new Set(
                chapters.map(({ language }) => language).filter(Boolean),
            );
            const language =
                book.language ??
                (chapterLanguages.size === 1 && chapters.every(({ language }) => language)
                    ? [...chapterLanguages][0]
                    : undefined) ??
                'und';
            // Packaging only needs the finalized chapters and resources.
            chapters.length = 0;
            chaptersWithResources.clear();
            stylesheetIndices.clear();
            documents.clear();
            parentIndices.clear();
            const archive = await buildEpub({
                title: book.title,
                author: book.author,
                language,
                stylesheets,
                signal,
                assets,
                now: Date.now(),
                chapters: completed,
            });
            signal.throwIfAborted();
            const url = URL.createObjectURL(archive);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = sanitizeFilename(book.title) + '.epub';
            try {
                document.body.append(anchor);
                anchor.click();
            } finally {
                anchor.remove();
                setTimeout(() => URL.revokeObjectURL(url), 10000);
            }
            const warning = [
                stylesheetMissing ? 'The book stylesheet could not be loaded.' : '',
                unavailable ? unavailable + ' resources unavailable.' : '',
                omitted ? 'Some unsupported resource references were removed.' : '',
                rateLimited ? 'Resource downloads stopped after a server rate limit.' : '',
            ]
                .filter(Boolean)
                .join(' ');
            result = {
                stage: 'completed',
                warning,
                message:
                    'EPUB sent to browser downloads. Chapters: ' +
                    completed.length +
                    '. Resources: ' +
                    assets.length +
                    '.',
            };
        } catch (error) {
            result = signal.aborted
                ? { stage: 'cancelled', message: 'Export cancelled' }
                : {
                      stage: 'failed',
                      message:
                          error instanceof ExportError
                              ? error.message
                              : state.stage === 'packaging'
                                ? 'Could not package the EPUB. Retry the download.'
                                : 'Could not prepare this book for export. Refresh the reader and retry.',
                  };
        } finally {
            job.abort();
            await queue.drain();
            controller = undefined;
        }
        update(result);
    }

    function toggle() {
        if (controller) {
            controller.abort();
            onStateChange();
        } else if (available()) {
            controller = new AbortController();
            void run(controller);
        }
    }

    return { toggle, viewState };
}
