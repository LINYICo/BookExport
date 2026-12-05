import { httpsURL, imageSource } from '../resource.ts';
import { escapeXml, languageTag, validXmlText } from '../text.ts';
import { rewriteCss, type ResolveResource } from './css.ts';

const removedAttributes = new Set([
    'srcset',
    'data-srcset',
    'data-src',
    'poster',
    'ping',
    'background',
    'xml:base',
]);

export function parseChapter(
    source: string,
    readerUrl: string,
    catalogHref?: string,
    catalogFile?: string,
) {
    const clean = validXmlText(source);
    const template = document.createElement('template');
    const inert = template.content.ownerDocument;
    const docBody = inert.createElement('body');

    const externalDoctype =
        /^(\s*(?:(?:<\?[\s\S]*?\?>|<!--[\s\S]*?-->)\s*)*)<!DOCTYPE\s+html\s+(?:PUBLIC\s+(?:"[^"]*"|'[^']*')\s+|SYSTEM\s+)(?:"[^"]*"|'[^']*')\s*>/i;
    const xmlSource = clean.replace(externalDoctype, '$1');
    const externalXml = /<\?xml-stylesheet\b|<!DOCTYPE[^>]*(?:\bSYSTEM\b|\bPUBLIC\b|\[)/i;
    const xml = externalXml.test(xmlSource)
        ? undefined
        : new DOMParser().parseFromString(xmlSource, 'application/xhtml+xml');
    const xmlBody = xml?.querySelector('parsererror') ? undefined : xml?.querySelector('body');

    let root: Element;
    let body: Element | null;
    if (xml && xmlBody?.namespaceURI === docBody.namespaceURI) {
        root = xml.documentElement;
        body = xmlBody;
    } else {
        root = inert.createElement('html');
        root.innerHTML = xmlSource;
        body = root.querySelector('body');
        const opening = clean.match(
            /^\s*(?:(?:<!--[\s\S]*?-->|<!doctype[^>]*>|<\?[\s\S]*?\?>)\s*)*<html(?=[\s>])((?:[^>"']|"[^"]*"|'[^']*')*)>/i,
        )?.[1];
        if (opening) {
            template.innerHTML = '<div' + opening + '></div>';
            for (const name of ['lang', 'xml:lang', 'xml:base']) {
                const value = template.content.firstElementChild?.getAttribute(name);
                if (value !== null && value !== undefined) root.setAttribute(name, value);
            }
        }
    }
    const embeddedCss = Array.from(
        root.querySelectorAll('style'),
        (element) => element.textContent,
    ).join('\n');
    const canonical = root.querySelector('link[rel="canonical"]')?.getAttribute('href');
    const catalog = catalogHref?.trim() ?? '';
    const archiveBase = 'https://bookexport.invalid/';
    const catalogURL = /^(?:https:\/\/|\/\/)/i.test(catalog)
        ? httpsURL(catalog, readerUrl)
        : undefined;
    const archiveHref =
        httpsURL(catalogFile ?? '', archiveBase)?.href ??
        (!catalogURL ? httpsURL(catalog, archiveBase)?.href : undefined);
    const href =
        catalogURL ??
        httpsURL(canonical ?? '', readerUrl) ??
        httpsURL(catalog, archiveBase) ??
        httpsURL(catalogFile ?? '', archiveBase);
    const documentUrl = href ?? new URL(readerUrl);
    const htmlBase = httpsURL(
        root.querySelector('base[href]')?.getAttribute('href') ?? '',
        documentUrl.href,
    );
    const rootBase = httpsURL(root.getAttribute('xml:base') ?? '', documentUrl.href);
    const bodyBase = httpsURL(body?.getAttribute('xml:base') ?? '', (rootBase ?? documentUrl).href);
    const base = htmlBase ?? bodyBase ?? rootBase ?? documentUrl;
    if (body) {
        for (const name of ['class', 'id', 'style']) {
            const value = body.getAttribute(name);
            if (value !== null) docBody.setAttribute(name, value);
        }
        const direction = body.getAttribute('dir')?.toLowerCase();
        if (direction === 'ltr' || direction === 'rtl' || direction === 'auto')
            docBody.dir = direction;
        const language = languageTag(body.getAttribute('lang') ?? body.getAttribute('xml:lang'));
        if (language) docBody.lang = language;
        if (body.ownerDocument === inert) {
            while (body.firstChild) docBody.append(body.firstChild);
        } else {
            for (const node of body.childNodes) docBody.append(inert.importNode(node, true));
        }
    }
    docBody
        .querySelectorAll(
            'script, iframe, frame, object, embed, link, base, meta, form, audio, video, style, foreignObject, animate, animateMotion, animateTransform, set, discard, template',
        )
        .forEach((element) => element.remove());
    for (const element of docBody.querySelectorAll('*')) {
        const html = element.namespaceURI === docBody.namespaceURI;
        if (element.localName === 'source') continue;
        if (html && element.localName === 'title') {
            element.remove();
            continue;
        }
        if (html && element.localName === 'img') {
            const sets = [
                element.getAttribute('data-srcset') ?? '',
                element.getAttribute('srcset') ?? '',
            ];
            const picture = element.parentElement;
            if (picture?.localName === 'picture' && picture.namespaceURI === docBody.namespaceURI) {
                for (const candidate of picture.children) {
                    if (candidate === element) break;
                    if (candidate.localName === 'source')
                        sets.push(
                            candidate.getAttribute('data-srcset') ?? '',
                            candidate.getAttribute('srcset') ?? '',
                        );
                }
            }
            const source = imageSource(
                element.getAttribute('src') ?? '',
                element.getAttribute('data-src') ?? '',
                base.href,
                sets,
            );
            if (source) element.setAttribute('src', source);
            element.removeAttribute('active');
        }
        for (const attribute of Array.from(element.attributes)) {
            const { name, value, namespaceURI, localName } = attribute;
            if (name.toLowerCase().startsWith('on') || removedAttributes.has(name)) {
                element.removeAttributeNode(attribute);
                continue;
            }
            const xlink = namespaceURI === 'http://www.w3.org/1999/xlink' && localName === 'href';
            if (name === 'href' || xlink) {
                const permitted =
                    value.startsWith('#') ||
                    (['a', 'image'].includes(element.localName) && httpsURL(value, base.href));
                if (!permitted || (xlink && ['a', 'image'].includes(element.localName))) {
                    element.removeAttributeNode(attribute);
                    if (permitted && !element.hasAttribute('href'))
                        element.setAttribute('href', value);
                }
            }
            if (name === 'src' && element.localName !== 'img')
                element.removeAttributeNode(attribute);
        }
        const anchorName = element.localName === 'a' && element.getAttribute('name');
        if (anchorName && !element.id) element.id = anchorName;
    }
    docBody.querySelectorAll('source').forEach((element) => element.remove());
    const properties = [
        ...(docBody.querySelector('svg') ? ['svg' as const] : []),
        ...(docBody.querySelector('math') ? ['mathml' as const] : []),
    ];
    return {
        body: docBody,
        base: base.href,
        href: href?.href,
        archiveHref,
        properties,
        embeddedCss,
        language: languageTag(
            body?.getAttribute('lang') ||
                body?.getAttribute('xml:lang') ||
                root.getAttribute('xml:lang') ||
                root.getAttribute('lang'),
        ),
    };
}

type ParsedChapter = ReturnType<typeof parseChapter>;
export type ChapterDocument = Omit<ParsedChapter, 'body'> & {
    markup: string;
    anchors: Set<string>;
    title: string;
};

export function chapterResources(
    body: Element,
    css: string,
    resolve: ResolveResource,
    use: (path: string) => void,
) {
    for (const image of body.querySelectorAll('img, svg image')) {
        const html = image.localName === 'img';
        const attribute = html ? 'src' : image.hasAttribute('href') ? 'href' : 'xlink:href';
        const src = image.getAttribute(attribute);
        const href = resolve(src ?? '', 'image');
        if (!html && attribute === 'href') image.removeAttribute('xlink:href');
        if (href) {
            image.setAttribute(attribute, href);
            use(href);
            if (html && !image.hasAttribute('alt')) image.setAttribute('alt', '');
        } else if (html) {
            const alt = image.getAttribute('alt');
            const label = alt ? '[Illustration: ' + alt + ']' : '[Image]';
            if (!image.id) image.replaceWith(label);
            else {
                const placeholder = body.ownerDocument.createElementNS(
                    'http://www.w3.org/1999/xhtml',
                    'span',
                );
                placeholder.id = image.id;
                placeholder.textContent = label;
                image.replaceWith(placeholder);
            }
        } else if (image.id) {
            const placeholder = body.ownerDocument.createElementNS(image.namespaceURI, 'g');
            placeholder.id = image.id;
            image.replaceWith(placeholder);
        } else image.remove();
    }

    const styled = body.hasAttribute('style')
        ? [body, ...body.querySelectorAll('[style]')]
        : body.querySelectorAll('[style]');
    for (const element of styled) {
        const text = element.getAttribute('style') ?? '';
        const style = rewriteCss(text, resolve, true, use);
        if (style !== text) element.setAttribute('style', style);
    }
    for (const element of body.querySelectorAll('svg, svg *')) {
        for (const { name, value } of Array.from(element.attributes)) {
            if (name === 'style') continue;
            const escapedPresentation =
                value.includes('\\') &&
                /^(?:fill|stroke|clip-path|mask|filter|cursor|color-profile|marker(?:-start|-mid|-end)?)$/i.test(
                    name,
                );
            if (!escapedPresentation && !/url\s*\(/i.test(value)) continue;
            if (/^url\(\s*['"]?#[\w:.-]+['"]?\s*\)$/i.test(value.trim())) continue;
            element.removeAttribute(name);
            resolve('');
        }
    }
    return rewriteCss(css, resolve, false, use);
}

export function chapterIndex(chapters: ChapterDocument[]) {
    const documents = new Map<string, number[]>();
    for (const [index, chapter] of chapters.entries()) {
        for (const href of [chapter.href, chapter.archiveHref]) {
            if (!href) continue;
            const url = new URL(href);
            url.hash = '';
            const entries = documents.get(url.href);
            if (!entries) documents.set(url.href, [index]);
            else if (entries.at(-1) !== index) entries.push(index);
        }
    }
    return documents;
}

export function rewriteChapterLinks(
    body: Element,
    index: number,
    chapters: ChapterDocument[],
    documents: Map<string, number[]>,
) {
    const chapter = chapters[index];
    if (!chapter) return;
    for (const anchor of body.querySelectorAll('a[href]')) {
        const href = anchor.getAttribute('href')?.trim() ?? '';
        const url = httpsURL(href, chapter.base);
        if (!url) {
            anchor.removeAttribute('href');
            continue;
        }
        let fragment = url.hash;
        const fullHref = url.href;
        url.hash = '';
        let id = '';
        try {
            id = decodeURIComponent(fragment.slice(1));
        } catch {
            fragment = '';
        }
        const archive =
            chapter.archiveHref && !/^(?:https:\/\/|\/\/)/i.test(href)
                ? httpsURL(href, chapter.archiveHref)
                : undefined;
        if (archive) archive.hash = '';
        const candidates =
            documents.get(url.href) ?? (archive && documents.get(archive.href)) ?? [];
        const target = href.startsWith('#')
            ? index
            : (candidates.find((candidate) => chapters[candidate]?.href === fullHref) ??
              (id
                  ? candidates.find((candidate) => chapters[candidate]?.anchors.has(id))
                  : undefined) ??
              (candidates.length === 1 || !fragment ? candidates[0] : undefined));
        if (target !== undefined) {
            if (fragment && !chapters[target]?.anchors.has(id)) fragment = '';
            if (target === index && !fragment && href.startsWith('#')) {
                anchor.removeAttribute('href');
                continue;
            }
            const filename =
                target === index && fragment
                    ? ''
                    : chapterFileName(target + 1).slice('text/'.length);
            anchor.setAttribute('href', filename + fragment);
        } else if (candidates.length || !/^https:\/\//i.test(href)) anchor.removeAttribute('href');
    }
}

export function chapterFileName(index: number) {
    return 'text/chapter_' + String(index).padStart(4, '0') + '.xhtml';
}

export function makeChapterXhtml(
    title: string,
    source: string,
    css = '',
    options: {
        language?: string;
        attributes?: Readonly<Record<string, string>>;
        hasHeading?: boolean;
        stylesheet?: string;
    } = {},
) {
    const language = languageTag(options.language) ?? 'und';
    const attributes = Object.entries(options.attributes ?? {})
        .filter(([name]) => ['class', 'id', 'dir', 'lang', 'style'].includes(name))
        .map(([name, value]) => ' ' + name + '="' + escapeXml(value) + '"')
        .join('');
    const heading = options.hasHeading ? '' : '<h1>' + escapeXml(title) + '</h1>';
    return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${language}" xml:lang="${language}">
<head><meta charset="utf-8"/><title>${escapeXml(title)}</title>
<link rel="stylesheet" type="text/css" href="../${escapeXml(options.stylesheet ?? 'styles/weread.css')}"/>${css ? '<style>' + escapeXml(css) + '</style>' : ''}</head>
<body${attributes}>${heading}${source}</body></html>`;
}
