import { escapeXml, languageTag } from '../text.ts';
import { chapterFileName, makeChapterXhtml } from './document.ts';
import { buildZip, type ZipEntry } from './zip.ts';

export interface EpubAsset {
    href: string;
    mediaType: string;
    data: Uint8Array<ArrayBuffer>;
}

export interface EpubChapter {
    title: string;
    source: string;
    properties?: readonly ('svg' | 'mathml')[];
    embeddedCss?: string;
    stylesheet?: number;
    language?: string;
    attributes?: Record<string, string>;
    hasHeading?: boolean;
    parent?: number;
    sections?: readonly { id: number; title: string }[];
}

function chapterTree(chapters: EpubChapter[]) {
    interface Node {
        index?: number;
        section?: number;
        title: string;
        children: Node[];
    }
    const roots: Node[] = [];
    const ancestors: Node[] = [];
    for (const [index, chapter] of chapters.entries()) {
        const depth = ancestors.findLastIndex((node) => node.index === chapter.parent);
        ancestors.length = depth + 1;
        let siblings = ancestors.at(-1)?.children ?? roots;
        for (const { id, title } of chapter.sections?.slice(0, 64 - ancestors.length) ?? []) {
            let section = siblings.at(-1);
            if (section?.section !== id) {
                section = { section: id, title, children: [] };
                siblings.push(section);
            }
            siblings = section.children;
        }
        const node = { index, title: chapter.title, children: [] };
        siblings.push(node);
        if (ancestors.length < 64) ancestors.push(node);
    }
    function nav(nodes: Node[]): string {
        return (
            '<ol>' +
            nodes
                .map(({ index, title, children }) => {
                    const label = escapeXml(title);
                    const destination =
                        index === undefined
                            ? '<span>' + label + '</span>'
                            : '<a href="' + chapterFileName(index + 1) + '">' + label + '</a>';
                    return '<li>' + destination + (children.length ? nav(children) : '') + '</li>';
                })
                .join('\n') +
            '</ol>'
        );
    }
    return nav(roots);
}

export function completeChapterStyles(
    indices: Map<string, number>,
    chapterStyles: (number | undefined)[],
) {
    if (!chapterStyles.includes(undefined)) return { fallbackStyle: 0, stylesheetMissing: false };
    if (indices.size === 1 && !indices.has(''))
        return { fallbackStyle: 0, stylesheetMissing: false };
    let fallbackStyle = indices.get('');
    if (fallbackStyle === undefined) {
        fallbackStyle = indices.size;
        indices.set('', fallbackStyle);
    }
    return { fallbackStyle, stylesheetMissing: true };
}

export async function buildEpub({
    title,
    author,
    language,
    chapters,
    stylesheets,
    now,
    signal,
    assets = [],
    consume = false,
}: {
    title: string;
    author?: string | undefined;
    language?: string;
    chapters: EpubChapter[];
    stylesheets: string[];
    now: number;
    signal?: AbortSignal;
    assets?: EpubAsset[];
    consume?: boolean;
}) {
    const encoder = new TextEncoder();
    const bookUuid = 'urn:uuid:' + crypto.randomUUID();
    const modified = new Date(now).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const creator = String(author ?? '').trim();
    const lang = languageTag(language) ?? 'und';
    const toc = chapterTree(chapters);
    const xml = '<?xml version="1.0" encoding="utf-8"?>';
    const nav = `${xml}
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en">
<head><meta charset="utf-8"/><title>Table of Contents</title></head>
<body><nav epub:type="toc" id="toc"><h1>Table of Contents</h1>${toc}</nav></body>
</html>`;
    const sheets = (stylesheets.length ? stylesheets : ['']).map((css, index) => ({
        href: index ? 'styles/weread_' + (index + 1) + '.css' : 'styles/weread.css',
        css: css || 'body { line-height: 1.6; }\n',
    }));
    const chapterItems = chapters
        .map((chapter, i) => {
            const properties = chapter.properties?.length
                ? ` properties="${chapter.properties.join(' ')}"`
                : '';
            return `<item id="chapter_${i + 1}" href="${chapterFileName(i + 1)}" media-type="application/xhtml+xml"${properties}/>`;
        })
        .join('\n');
    const assetItems = Array.from(
        assets,
        (asset, i) =>
            `<item id="asset_${i + 1}" href="${escapeXml(asset.href)}" media-type="${escapeXml(asset.mediaType)}"/>`,
    ).join('\n');
    const spine = chapters.map((_, i) => `<itemref idref="chapter_${i + 1}"/>`).join('\n');
    const opf = `${xml}
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">${bookUuid}</dc:identifier>
<dc:title>${escapeXml(title)}</dc:title>
${creator ? `<dc:creator>${escapeXml(creator)}</dc:creator>` : ''}
<dc:language>${lang}</dc:language>
<meta property="dcterms:modified">${modified}</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
${sheets.map(({ href }, index) => `<item id="style_${index}" href="${href}" media-type="text/css"/>`).join('\n')}
${chapterItems}
${assetItems}
</manifest>
<spine>${spine}</spine>
</package>`;
    const container = `${xml}
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`;
    function* entries(): Iterable<ZipEntry> {
        yield { name: 'mimetype', data: encoder.encode('application/epub+zip'), compress: false };
        yield { name: 'META-INF/container.xml', data: encoder.encode(container) };
        yield { name: 'OEBPS/content.opf', data: encoder.encode(opf) };
        yield { name: 'OEBPS/nav.xhtml', data: encoder.encode(nav) };
        for (const [index, sheet] of sheets.entries()) {
            yield { name: 'OEBPS/' + sheet.href, data: encoder.encode(sheet.css) };
            if (consume) {
                sheet.css = '';
                if (index < stylesheets.length) stylesheets[index] = '';
            }
        }
        for (const asset of assets) {
            yield { name: 'OEBPS/' + asset.href, data: asset.data, compress: false };
            if (consume) asset.data = new Uint8Array();
        }
        for (const [i, chapter] of chapters.entries()) {
            signal?.throwIfAborted();
            const source = makeChapterXhtml(chapter.title, chapter.source, chapter.embeddedCss, {
                stylesheet: sheets[chapter.stylesheet ?? 0]!.href,
                language: chapter.language ?? lang,
                ...(chapter.attributes ? { attributes: chapter.attributes } : {}),
                ...(chapter.hasHeading !== undefined ? { hasHeading: chapter.hasHeading } : {}),
            });
            yield { name: 'OEBPS/' + chapterFileName(i + 1), data: encoder.encode(source) };
            if (consume) {
                chapter.source = '';
                delete chapter.embeddedCss;
            }
        }
    }
    return buildZip(entries(), now, signal);
}

export function sanitizeFilename(name: unknown) {
    const normalized = String(name)
        .replace(/[\p{Cc}/:]/gu, '')
        .trim()
        .replace(/[. ]+$/, '')
        .replace(/(?:\.epub)+$/i, '')
        .replace(/[. ]+$/, '');
    const encoder = new TextEncoder();
    const bytes = new Uint8Array(250);
    const { read } = encoder.encodeInto(normalized, bytes);
    return normalized.slice(0, read).replace(/[. ]+$/, '') || 'bookexport';
}
