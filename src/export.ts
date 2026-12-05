import { rewriteCss } from './epub/css.ts';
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
    type ChapterDocument,
} from './epub/document.ts';
import { resourceURL, type FetchAsset, type ResourceReference } from './resource.ts';
import {
    createStylesheetCache,
    discoverResources,
    prepareChapter,
    readChapterBody,
} from './epub/prepare.ts';
import { wait, yieldTask } from './io.ts';
import { createWeReadClient, ExportError } from './weread/client.ts';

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
            const chapters: (ChapterDocument & {
                stylesheet: number | undefined;
                resources: boolean;
            })[] = [];
            let parser: DOMParser | undefined;
            let serializer: XMLSerializer | undefined;
            const parentIndices = new Map(
                catalog.map((chapter, index) => [String(Number(chapter.chapterUid)), index]),
            );
            let retainedText = 0;
            function retainText(characters: number) {
                retainedText += characters * 2;
                if (retainedText > 96 * 1024 * 1024)
                    throw new ExportError('The book text exceeds the export size limit.');
            }
            const stylesheetIndices = new Map<string, number>();
            const resourceStyles = new Set<number>();
            const stylesheetCache = createStylesheetCache();
            total = catalog.length;
            let nextChapterAt = 0;
            update({ stage: 'chapters', message: 'Downloading chapters' });
            for (const chapter of catalog) {
                signal.throwIfAborted();
                const delay = nextChapterAt - performance.now();
                if (delay > 0) await wait(delay, signal);
                const source = await client.chapter(book, chapter);
                parser ??= new DOMParser();
                serializer ??= new XMLSerializer();
                const { body, ...parsed } = parseChapter(
                    source,
                    readerUrl,
                    chapter.href,
                    chapter.file,
                    parser,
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
                retainText(markup.length + parsed.embeddedCss.length);
                const current: (typeof chapters)[number] = {
                    ...parsed,
                    title: chapter.title || String(chapter.chapterUid),
                    markup,
                    stylesheet: undefined,
                    resources: false,
                    anchors: new Set([
                        body.id,
                        ...Array.from(body.querySelectorAll('[id]'), (node) => node.id),
                    ]),
                };
                chapters.push(current);
                const references = discoverResources(parsed.base, (resolve, use) =>
                    chapterResources(body, parsed.embeddedCss, resolve, use),
                );
                current.resources = references.length > 0;
                const [, style] = await Promise.all([
                    queue.add(references, parsed.base),
                    wait(shardDelayMs(), signal)
                        .then(() => client.css(book, chapter))
                        .then((style) => {
                            if (chapters.length < total)
                                nextChapterAt = performance.now() + chapterDelayMs();
                            return style;
                        }),
                ]);
                let index =
                    style.status === 'ok' ? stylesheetCache.get(style.css, parsed.base) : undefined;
                if (style.status === 'ok' && index === undefined) {
                    const styleReferences: ResourceReference[] = [];
                    let hasReferences = false;
                    const css = rewriteCss(
                        style.css,
                        (value, kind) => {
                            hasReferences = true;
                            const url = resourceURL(value, parsed.base);
                            if (!url) styleReferences.push({ value, kind });
                            return url;
                        },
                        false,
                        (value, kind) => styleReferences.push({ value, kind }),
                    );
                    await queue.add(styleReferences, parsed.base);
                    index = stylesheetIndices.get(css);
                    if (index === undefined) {
                        retainText(css.length);
                        index = stylesheetIndices.size;
                        stylesheetIndices.set(css, index);
                    }
                    if (styleReferences.length) resourceStyles.add(index);
                    stylesheetCache.set(style.css, hasReferences ? parsed.base : '', index);
                }
                current.stylesheet = index;
                done = chapters.length;
                onStateChange();
            }

            stylesheetCache.clear();
            const { fallbackStyle, stylesheetMissing } = completeChapterStyles(
                stylesheetIndices,
                chapters.map(({ stylesheet }) => stylesheet),
            );
            await yieldTask(signal);
            signal.throwIfAborted();
            update({ stage: 'images', message: 'Finishing resource downloads…' });
            await queue.drain();
            signal.throwIfAborted();

            const outputParser = parser!;
            await queue.recoverBudget(async (resolve, use) => {
                for (const [index, bodyChapter] of chapters.entries()) {
                    if (!bodyChapter.resources) continue;
                    signal.throwIfAborted();
                    const body = readChapterBody(outputParser, bodyChapter);
                    chapterResources(
                        body,
                        bodyChapter.embeddedCss,
                        (value, kind) => resolve(value, bodyChapter.base, kind),
                        use,
                    );
                    if (index % 16 === 0) await yieldTask(signal);
                }
                for (const [css, index] of stylesheetIndices) {
                    if (!resourceStyles.has(index)) continue;
                    signal.throwIfAborted();
                    rewriteCss(css, (value, kind) => resolve(value, readerUrl, kind), false, use);
                    if (index % 16 === 15) await yieldTask(signal);
                }
            });
            update({ stage: 'packaging', message: 'Packaging EPUB…' });
            const documents = chapterIndex(chapters);
            const outputSerializer = serializer!;
            const completed: EpubChapter[] = [];
            const usedPaths = new Set<string>();
            const use = (path: string) => usedPaths.add(path);
            for (const [index, chapter] of chapters.entries()) {
                signal.throwIfAborted();
                const prepared = prepareChapter({
                    parser: outputParser,
                    serializer: outputSerializer,
                    chapter,
                    index,
                    chapters,
                    documents,
                    resolve: (value, kind) => queue.path(value, chapter.base, kind),
                    use,
                });
                const parent = parentIndices.get(String(catalog[index]?.parentChapterUid ?? ''));
                completed.push({
                    ...prepared,
                    stylesheet: chapter.stylesheet ?? fallbackStyle,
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
                    resourceStyles.has(index)
                        ? rewriteCss(
                              css,
                              (value, kind) => queue.path(value, readerUrl, kind),
                              false,
                              use,
                          )
                        : css,
                );
                if (index % 16 === 15) await yieldTask(signal);
            }
            const { assets, unavailable, omitted, rateLimited, failures } =
                queue.takeResult(usedPaths);
            const firstLanguage = chapters[0]?.language;
            const language =
                book.language ??
                (chapters.every(({ language }) => language === firstLanguage)
                    ? firstLanguage
                    : undefined) ??
                'und';
            chapters.length = 0;
            stylesheetIndices.clear();
            resourceStyles.clear();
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
                consume: true,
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
                failures.timeout ? failures.timeout + ' timed out.' : '',
                failures.limit ? failures.limit + ' exceeded download or memory limits.' : '',
                failures.unsupported ? failures.unsupported + ' used unsupported formats.' : '',
                failures.policy ? failures.policy + ' were blocked by resource policy.' : '',
                failures.unavailable ? failures.unavailable + ' could not be retrieved.' : '',
                omitted ? 'Some unsupported resource references were removed.' : '',
                failures.permission
                    ? 'Grant BookExport access to the resource websites in Safari Settings, then retry.'
                    : '',
                failures.redirect ? 'Some resource redirects were blocked.' : '',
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
