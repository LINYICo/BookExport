import { isExtensionOrigin, readArchiveResponse, type ArchiveRequest } from './worker-protocol.ts';
import { buildZip, type ZipEntry } from './zip.ts';

export type ArchiveBuilder = (
    entries: () => Iterable<ZipEntry>,
    now: number,
    signal?: AbortSignal,
) => Promise<Blob>;

function archiveInWorker(
    worker: Worker,
    entries: Iterator<ZipEntry>,
    now: number,
    signal?: AbortSignal,
): Promise<Blob> {
    return new Promise((resolve, reject) => {
        let settled = false;
        let stopping = false;
        let ended = false;
        let failure: unknown;
        let timer: ReturnType<typeof setTimeout>;
        const send = (message: ArchiveRequest) => worker.postMessage(message);

        function finish(error?: unknown, bytes?: ArrayBuffer) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            signal?.removeEventListener('abort', cancel);
            worker.onmessage = null;
            worker.onerror = null;
            worker.onmessageerror = null;
            worker.terminate();
            try {
                entries.return?.();
            } catch {}
            if (signal?.aborted) reject(signal.reason);
            else if (bytes && !stopping)
                resolve(new Blob([bytes], { type: 'application/epub+zip' }));
            else reject(failure ?? error ?? new Error('Archive worker failed.'));
        }

        function stop(error: unknown) {
            if (settled || stopping) return;
            stopping = true;
            failure = error;
            clearTimeout(timer);
            try {
                send({ kind: 'cancel' });
                timer = setTimeout(() => finish(error), 5000);
            } catch {
                finish(error);
            }
        }

        function cancel() {
            stop(signal?.reason);
        }

        function deadline(ms: number) {
            clearTimeout(timer);
            timer = setTimeout(() => stop(new Error('Archive worker timed out.')), ms);
        }

        worker.onerror = () => finish(new Error('Archive worker is unavailable.'));
        worker.onmessageerror = () => stop(new Error('Archive worker message is invalid.'));
        worker.onmessage = ({ data: message }: MessageEvent<unknown>) => {
            if (settled) return;
            const data = readArchiveResponse(message);
            if (!data) stop(new Error('Archive worker message is invalid.'));
            else if (data.kind === 'failed') finish();
            else if (data.kind === 'done') {
                if (ended) finish(undefined, data.bytes);
                else stop(new Error('Archive worker completed before receiving all entries.'));
            } else if (!stopping) {
                if (ended) {
                    stop(new Error('Archive worker requested entries after completion.'));
                    return;
                }
                deadline(60000);
                try {
                    const next = entries.next();
                    if (next.done) {
                        ended = true;
                        send({ kind: 'end' });
                    } else send({ kind: 'entry', entry: next.value });
                } catch (error) {
                    stop(error);
                }
            }
        };
        signal?.addEventListener('abort', cancel, { once: true });
        deadline(5000);
        if (signal?.aborted) finish(signal.reason);
        else {
            try {
                send({ kind: 'start', now });
            } catch (error) {
                finish(error);
            }
        }
    });
}

export function createArchiveBuilder(
    workerURL: string,
    createWorker: (url: string) => Worker = (url) => new Worker(url, { type: 'module' }),
): ArchiveBuilder {
    let workerAvailable = isExtensionOrigin(URL.parse(workerURL)?.protocol ?? '');
    return async (entries, now, signal) => {
        signal?.throwIfAborted();
        if (workerAvailable) {
            try {
                const iterator = entries()[Symbol.iterator]();
                let worker: Worker;
                try {
                    worker = createWorker(workerURL);
                } catch (error) {
                    iterator.return?.();
                    throw error;
                }
                return await archiveInWorker(worker, iterator, now, signal);
            } catch {
                signal?.throwIfAborted();
                workerAvailable = false;
            }
        }
        return buildZip(entries(), now, signal);
    };
}
