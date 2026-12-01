import { resourceURL, type ResourceReference } from '../resource.ts';
import type { EpubChapter } from './builder.ts';
import type { ResolveResource } from './css.ts';
import { chapterResources, rewriteChapterLinks, type ChapterDocument } from './document.ts';

export function discoverResources(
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
    const hasHeading = Array.from(body.querySelectorAll('h1, h2, h3, h4, h5, h6')).some(
        (heading) => heading.textContent.trim() === chapter.title.trim(),
    );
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
    const entries = new Map<string, { source: string; base: string; index: number }>();
    let characters = 0;
    const key = (source: string, base: string) => base.length + ':' + base + source;

    return {
        get(source: string, base: string) {
            if (source.length + base.length > maxCharacters) return;
            const id = key(source, base);
            const entry = entries.get(id);
            if (!entry) return;
            entries.delete(id);
            entries.set(id, entry);
            return entry.index;
        },
        set(source: string, base: string, index: number) {
            const size = source.length + base.length;
            if (size > maxCharacters) return;
            const id = key(source, base);
            const previous = entries.get(id);
            if (previous) {
                characters -= previous.source.length + previous.base.length;
                entries.delete(id);
            }
            while (entries.size >= maxEntries || characters + size > maxCharacters) {
                const oldest = entries.entries().next().value;
                if (!oldest) break;
                entries.delete(oldest[0]);
                characters -= oldest[1].source.length + oldest[1].base.length;
            }
            entries.set(id, { source, base, index });
            characters += size;
        },
        clear() {
            entries.clear();
            characters = 0;
        },
    };
}
