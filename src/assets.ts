import type { EpubAsset } from './epub/builder.ts';
import { wait } from './io.ts';
import {
    resourceFormat,
    resourceLimit,
    resourceURL,
    validResourceLimit,
    type FetchAsset,
    type ResourceFailure,
    type ResourceKind,
    type ResourceReference,
} from './resource.ts';

const defaultBudget = 128 * 1024 * 1024;
const maxPending = 32;

type Job = {
    url: string;
    index: number;
    kinds: Set<ResourceKind | undefined>;
    status?: ResourceFailure | 'downloaded';
    asset?: EpubAsset;
    mismatchedType?: string;
    limitedAt?: number;
};

function matchesKind(mediaType: string, kind?: ResourceKind) {
    return !kind || mediaType.startsWith(kind + '/');
}

export function createAssetQueue(
    fetchAsset: FetchAsset,
    signal: AbortSignal,
    resourceDelayMs: () => number,
    {
        concurrency = 4,
        budget = defaultBudget,
        maxResource = resourceLimit,
        transferOverhead = 0,
    } = {},
) {
    if (!Number.isSafeInteger(concurrency) || concurrency < 1)
        throw new RangeError('Resource concurrency must be a positive integer.');
    if (!Number.isSafeInteger(budget) || budget < 0)
        throw new RangeError('Resource budget must be a nonnegative safe integer.');
    if (!validResourceLimit(maxResource)) throw new RangeError('Invalid resource size limit.');
    if (!Number.isSafeInteger(transferOverhead) || transferOverhead < 0)
        throw new RangeError('Transfer overhead must be a nonnegative safe integer.');
    const jobs = new Map<string, Job>();
    const pending: Job[] = [];
    const active = new Set<Promise<void>>();
    const rejected = new Set<string>();
    let omitted = false;
    let retained = 0;
    let reserved = 0;
    let draining = false;
    let rateLimited = false;
    const noMoreRequests = new AbortController();
    const pacing = AbortSignal.any([signal, noMoreRequests.signal]);

    function allowance(free: number) {
        return Math.max(0, Math.min(maxResource, Math.floor((free - transferOverhead) / 2)));
    }

    function pump() {
        if (signal.aborted) return;
        if (rateLimited) {
            for (const job of pending) job.status = 'rate-limited';
            pending.length = 0;
            noMoreRequests.abort();
            return;
        }
        while (active.size < concurrency && pending.length) {
            const free = budget - retained - reserved;
            const limit = allowance(free);
            if (limit < maxResource && reserved > 0) return;
            const job = pending.shift();
            if (!job) return;
            if (limit <= 0) {
                job.status = 'limit';
                if (allowance(budget) > 0) job.limitedAt = 0;
                continue;
            }
            const task = download(job, limit).finally(() => {
                active.delete(task);
                pump();
            });
            active.add(task);
        }
        if (draining && !pending.length) noMoreRequests.abort();
    }

    async function download(job: Job, limit: number) {
        const reservation = limit * 2 + transferOverhead;
        reserved += reservation;
        delete job.limitedAt;
        try {
            const result = await fetchAsset(job.url, limit, signal);
            signal.throwIfAborted();
            if (result.status !== 'downloaded') {
                job.status = result.status;
                if (result.status === 'rate-limited') {
                    rateLimited = true;
                    pump();
                }
            } else if (result.data.length > limit) job.status = 'limit';
            else {
                const kind = resourceFormat(result.data);
                if (
                    !kind ||
                    !job.kinds.values().some((expected) => matchesKind(kind.mediaType, expected))
                ) {
                    if (kind) job.mismatchedType = kind.mediaType;
                    job.status = 'unsupported';
                } else {
                    job.status = 'downloaded';
                    retained += result.data.length;
                    job.asset = {
                        href: 'images/image_' + job.index + kind.ext,
                        mediaType: kind.mediaType,
                        data: result.data,
                    };
                }
            }
        } catch {
            job.status = signal.aborted ? 'cancelled' : 'unavailable';
        } finally {
            if (job.status === 'limit' && limit < allowance(budget)) job.limitedAt = limit;
            reserved -= reservation;
            if (pending.length && active.size < concurrency) queueMicrotask(pump);
        }
        if (!pacing.aborted) await wait(resourceDelayMs(), pacing).catch(() => {});
    }

    async function add(values: Iterable<string | ResourceReference>, base: string) {
        if (draining) throw new Error('The resource queue is closed.');
        for (const entry of values) {
            signal.throwIfAborted();
            const { value, kind } =
                typeof entry === 'string' ? { value: entry, kind: undefined } : entry;
            if (!value.trim()) {
                omitted = true;
                continue;
            }
            const url = resourceURL(value, base);
            if (!url) {
                const key = URL.parse(value, base);
                if (key) key.hash = '';
                const identity = key?.href ?? value;
                rejected.add(identity);
                continue;
            }
            const existing = jobs.get(url);
            if (existing) {
                const newKind = !existing.kinds.has(kind);
                existing.kinds.add(kind);
                if (
                    !newKind ||
                    !existing.mismatchedType ||
                    !matchesKind(existing.mismatchedType, kind)
                )
                    continue;
                delete existing.mismatchedType;
            }
            while (pending.length >= maxPending && active.size) {
                await Promise.race(active);
                signal.throwIfAborted();
            }
            const job = existing ?? { url, index: jobs.size + 1, kinds: new Set([kind]) };
            jobs.set(url, job);
            if (rateLimited) job.status = 'rate-limited';
            else {
                pending.push(job);
                pump();
            }
        }
    }

    async function drain() {
        draining = true;
        if (!pending.length) noMoreRequests.abort();
        while (active.size) await Promise.all(active);
        if (signal.aborted) pending.length = 0;
    }

    function assetPath(job: Job | undefined, kind?: ResourceKind) {
        const asset = job?.asset;
        if (asset && matchesKind(asset.mediaType, kind)) return '../' + asset.href;
    }

    function lookup(value: string, base: string) {
        const url = resourceURL(value, base);
        return url ? jobs.get(url) : undefined;
    }

    function path(value: string, base: string, kind?: ResourceKind) {
        return assetPath(lookup(value, base), kind);
    }

    function result(usedPaths?: ReadonlySet<string>) {
        const assets: EpubAsset[] = [];
        const failures: Partial<Record<ResourceFailure, number>> = {};
        if (rejected.size) failures.policy = rejected.size;
        for (const { asset, status, kinds } of jobs.values()) {
            if (status === 'cancelled') continue;
            if (asset && (!usedPaths || usedPaths.has('../' + asset.href))) assets.push(asset);
            const failure =
                status === 'downloaded'
                    ? asset && kinds.values().some((kind) => !matchesKind(asset.mediaType, kind))
                        ? 'unsupported'
                        : undefined
                    : status;
            if (failure) failures[failure] = (failures[failure] ?? 0) + 1;
        }
        const unavailable = Object.values(failures).reduce((sum, count) => sum + count, 0);
        return {
            assets,
            unavailable,
            omitted,
            rateLimited,
            permissionDenied: failures.permission ?? 0,
            redirected: failures.redirect ?? 0,
            failures,
        };
    }

    type Released = Map<Job, Pick<EpubAsset, 'href' | 'mediaType'>>;

    function discardUnused(usedPaths: ReadonlySet<string>, released?: Released) {
        for (const job of jobs.values())
            if (job.asset && !usedPaths.has('../' + job.asset.href)) {
                const { href, mediaType, data } = job.asset;
                released?.set(job, { href, mediaType });
                retained -= data.length;
                delete job.asset;
            }
    }

    async function recoverBudget(
        scan: (resolve: typeof path, use: (path: string) => void) => void | Promise<void>,
    ) {
        async function collect(resolve: typeof path) {
            const used = new Set<string>();
            await scan(resolve, (href) => used.add(href));
            return used;
        }

        async function retry(job: Job, limit: number) {
            await wait(resourceDelayMs(), signal);
            await download(job, limit);
            signal.throwIfAborted();
        }

        for (let pass = 0; pass < 2; pass++) {
            signal.throwIfAborted();
            const maximum = allowance(budget);
            if (
                rateLimited ||
                !jobs.values().some(
                    (job) => job.limitedAt !== undefined && job.limitedAt < maximum,
                )
            )
                return;
            const used = await collect((value, base, kind) => {
                const job = lookup(value, base);
                if (job && job.status === 'limit' && job.limitedAt !== undefined)
                    return '../pending/' + job.index;
                return assetPath(job, kind);
            });
            signal.throwIfAborted();
            const before = retained;
            discardUnused(used);
            const released: Released = new Map();
            if (retained === before) {
                discardUnused(await collect(path), released);
                if (!released.size) return;
            }
            let retried = false;
            for (const job of jobs.values()) {
                if (rateLimited) break;
                if (job.limitedAt === undefined) continue;
                const limit = allowance(budget - retained);
                if (
                    limit <= job.limitedAt ||
                    !used.has('../pending/' + job.index)
                )
                    continue;
                await retry(job, limit);
                retried = true;
            }
            if (released.size) {
                const restored = await collect((value, base, kind) => {
                    const job = lookup(value, base);
                    const previous = job && released.get(job);
                    if (previous && matchesKind(previous.mediaType, kind))
                        return '../' + previous.href;
                    return assetPath(job, kind);
                });
                discardUnused(restored);
                for (const [job, previous] of released) {
                    if (!restored.has('../' + previous.href)) continue;
                    if (rateLimited) {
                        job.status = 'rate-limited';
                        continue;
                    }
                    const limit = allowance(budget - retained);
                    if (limit === 0) {
                        job.status = 'limit';
                        continue;
                    }
                    await retry(job, limit);
                }
            }
            if (rateLimited || !retried) return;
        }
    }

    function takeResult(usedPaths: ReadonlySet<string>) {
        if (!draining || active.size || pending.length)
            throw new Error('The resource queue must settle before transferring its result.');
        const output = result(usedPaths);
        jobs.clear();
        rejected.clear();
        retained = 0;
        return output;
    }

    return { add, drain, path, result, recoverBudget, takeResult };
}
