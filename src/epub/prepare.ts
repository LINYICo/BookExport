import { resourceURL, type ResourceReference } from '../resource.ts';
import type { EpubChapter } from './builder.ts';
import type { ResolveResource } from './css.ts';
import { chapterResources, rewriteChapterLinks, type ChapterDocument } from './document.ts';

export function discoverResources(
    base: string,
    rewrite: (resolve: ResolveResource, use: (path: string) => void) => void,
) {
    const candidates = new Map<string, string>();
    const pending = new Map<string, ResourceReference>();
    const references: ResourceReference[] = [];
    rewrite(
        (value, kind) => {
            const url = resourceURL(value, base);
            if (!url) {
                references.push({ value, kind });
                return;
            }
            const key = (kind ?? '') + ':' + url;
            const existing = candidates.get(key);
            if (existing) return existing;
            const path = '../candidate/' + candidates.size;
            candidates.set(key, path);
            pending.set(path, { value: url, kind });
            return path;
        },
        (path) => {
            const reference = pending.get(path);
            if (reference && pending.delete(path)) references.push(reference);
        },
    );
    return references;
}

export function readChapterBody(parser: DOMParser, chapter: ChapterDocument) {
    const body = parser.parseFromString(chapter.markup, 'application/xhtml+xml').documentElement;
    if (body.localName !== 'body') throw new Error('Could not prepare chapter XHTML.');
    return body;
}

export function prepareChapter({
    parser,
    serializer,
    chapter,
    index,
    chapters,
    documents,
    resolve,
    use,
}: {
    parser: DOMParser;
    serializer: XMLSerializer;
    chapter: ChapterDocument;
    index: number;
    chapters: ChapterDocument[];
    documents: Map<string, number[]>;
    resolve: ResolveResource;
    use: (path: string) => void;
}): EpubChapter {
    const body = readChapterBody(parser, chapter);
    const embeddedCss = chapterResources(body, chapter.embeddedCss, resolve, use);
    rewriteChapterLinks(body, index, chapters, documents);
    const attributes = Object.fromEntries(
        Array.from(body.attributes, ({ name, value }) => [name, value]),
    );
    const title = chapter.title.trim();
    const hasHeading = body
        .querySelectorAll('h1, h2, h3, h4, h5, h6')
        .values()
        .some((heading) => heading.textContent.trim() === title);
    const source = Array.from(body.childNodes, (node) => serializer.serializeToString(node)).join(
        '',
    );
    return {
        title: chapter.title,
        source,
        properties: chapter.properties,
        embeddedCss,
        attributes,
        hasHeading,
        ...(chapter.language ? { language: chapter.language } : {}),
    };
}

export function createStylesheetCache(maxEntries = 8, maxCharacters = 128 * 1024) {
    const entries = new Map<string, number>();
    let characters = 0;
    const key = (source: string, base: string) => base.length + ':' + base + source;

    return {
        get(source: string, base: string) {
            if (source.length > maxCharacters) return;
            const exact = source.length + base.length <= maxCharacters ? key(source, base) : '';
            const id = entries.has(exact) ? exact : key(source, '');
            const index = entries.get(id);
            if (index === undefined) return;
            entries.delete(id);
            entries.set(id, index);
            return index;
        },
        set(source: string, base: string, index: number) {
            if (maxEntries <= 0 || source.length + base.length > maxCharacters) return;
            const id = key(source, base);
            const size = id.length;
            if (size > maxCharacters) return;
            if (entries.delete(id)) characters -= size;
            while (entries.size >= maxEntries || characters + size > maxCharacters) {
                const oldest = entries.entries().next().value;
                if (!oldest) break;
                entries.delete(oldest[0]);
                characters -= oldest[0].length;
            }
            entries.set(id, index);
            characters += size;
        },
        clear() {
            entries.clear();
            characters = 0;
        },
    };
}
