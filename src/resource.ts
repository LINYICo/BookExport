import { ByteLimitError, readBounded } from './io.ts';

export const resourceLimit = 16 * 1024 * 1024;
const approvedHosts = ['weread.qq.com', 'tencent-cloud.com', 'myqcloud.com'];
export const resourceOrigins = approvedHosts.map((host) => 'https://*.' + host + '/*');

export type ResourceKind = 'image' | 'font';
export type ResourceReference = { value: string; kind?: ResourceKind | undefined };

const failureStatuses = [
    'unavailable',
    'timeout',
    'limit',
    'unsupported',
    'policy',
    'permission',
    'redirect',
    'cancelled',
    'rate-limited',
] as const;
export type ResourceFailure = (typeof failureStatuses)[number];
const failureStatusSet = new Set<unknown>(failureStatuses);
export type ResourceResponse =
    | { status: 'downloaded'; data: Uint8Array<ArrayBuffer> }
    | { status: ResourceFailure };
export type FetchAsset = (
    url: string,
    limit: number,
    signal: AbortSignal,
) => Promise<ResourceResponse>;

const signatures = [
    ['89504e470d0a1a0a', '.png', 'image/png'],
    ['ffd8ff', '.jpg', 'image/jpeg'],
    ['474946383761', '.gif', 'image/gif'],
    ['474946383961', '.gif', 'image/gif'],
    ['774f4632', '.woff2', 'font/woff2'],
    ['774f4646', '.woff', 'font/woff'],
    ['4f54544f', '.otf', 'font/otf'],
    ['00010000', '.ttf', 'font/ttf'],
] as const;

export function resourceFormat(data: Uint8Array) {
    const prefix = data.subarray(0, 12).toHex();
    if (prefix.startsWith('52494646') && prefix.slice(16) === '57454250')
        return { ext: '.webp', mediaType: 'image/webp' };
    for (const [signature, ext, mediaType] of signatures)
        if (prefix.startsWith(signature)) return { ext, mediaType };
    return null;
}

export function httpsURL(value: string, base?: string) {
    if (!value.trim()) return;
    const url = URL.parse(value, base);
    if (url?.protocol === 'https:' && !url.username && !url.password && !url.port) return url;
}

export function resourceURL(value: string, base?: string) {
    const url = httpsURL(value, base);
    if (
        !url ||
        !approvedHosts.some((host) => url.hostname === host || url.hostname.endsWith('.' + host))
    )
        return;
    url.hash = '';
    return url.href;
}

function sourceSetURL(value: string, base: string) {
    const tokens = /[\s,]*(\S+)/gy;
    for (let match = tokens.exec(value); match; match = tokens.exec(value)) {
        const raw = match[1]!;
        const candidate = raw.replace(/,+$/, '');
        if (!raw.endsWith(',')) {
            const comma = value.indexOf(',', tokens.lastIndex);
            const end = comma < 0 ? value.length : comma;
            const descriptor = value.slice(tokens.lastIndex, end).trim();
            tokens.lastIndex = comma < 0 ? end : end + 1;
            if (descriptor && !/^(?:[1-9]\d*w|(?:\d+|\d*\.\d+)x)$/.test(descriptor)) continue;
        }
        if (!candidate.startsWith('#')) {
            const address = resourceURL(candidate, base);
            if (address) return address;
        }
    }
}

export function imageSource(src: string, deferred: string, base: string, sets: string[] = []) {
    if (/^(?:https:\/\/|\/\/)/i.test(src.trim())) {
        const original = resourceURL(src.trim(), base);
        if (original) return original;
    }
    if (!deferred.trim().startsWith('#')) {
        const fallback = resourceURL(deferred.trim(), base);
        if (fallback) return fallback;
    }
    for (const set of sets) {
        const candidate = sourceSetURL(set, base);
        if (candidate) return candidate;
    }
    return src;
}

export function validResourceLimit(limit: unknown): limit is number {
    return (
        typeof limit === 'number' &&
        Number.isSafeInteger(limit) &&
        limit > 0 &&
        limit <= resourceLimit
    );
}

export function resourceRequest(value: unknown) {
    if (!value || typeof value !== 'object' || !('url' in value) || !('limit' in value)) return;
    const { url, limit } = value;
    if (typeof url === 'string' && validResourceLimit(limit)) return { url, limit };
}

export function isResourceFailure(status: unknown): status is ResourceFailure {
    return failureStatusSet.has(status);
}

export async function downloadResource(
    url: string,
    limit: number,
    signal: AbortSignal,
): Promise<ResourceResponse> {
    if (signal.aborted) return { status: 'cancelled' };
    if (!validResourceLimit(limit)) return { status: 'limit' };
    const address = resourceURL(url);
    if (!address) return { status: 'policy' };
    const deadline = AbortSignal.timeout(15000);
    const abort = AbortSignal.any([signal, deadline]);
    try {
        const response = await fetch(address, {
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            redirect: 'manual',
            signal: abort,
        });
        const redirected =
            response.type === 'opaqueredirect' ||
            response.redirected ||
            (response.status >= 300 && response.status < 400);
        const status = redirected
            ? 'redirect'
            : response.status === 429 || response.status === 503
              ? 'rate-limited'
              : !response.ok || !response.body
                ? 'unavailable'
                : resourceURL(response.url) !== address
                  ? 'policy'
                  : undefined;
        if (status) {
            void response.body?.cancel().catch(() => {});
            return { status };
        }
        return { status: 'downloaded', data: await readBounded(response, limit, abort) };
    } catch (error) {
        if (signal.aborted) return { status: 'cancelled' };
        if (deadline.aborted) return { status: 'timeout' };
        return { status: error instanceof ByteLimitError ? 'limit' : 'unavailable' };
    }
}
