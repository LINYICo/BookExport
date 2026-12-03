import { isExtensionOrigin, type ArchiveRequest, type ArchiveResponse } from './worker-protocol.ts';
import { buildZip, type ZipEntry } from './zip.ts';

export type ArchiveBuilder = (
    entries: () => Iterable<ZipEntry>,
    now: number,
    signal?: AbortSignal,
) => Promise<Blob>;

function archiveInWorker(
    worker: Worker,
    entries: Iterable<ZipEntry>,
    now: number,
    signal?: AbortSignal,
): Promise<Blob> {
    return new Promise((resolve, reject) => {
        const iterator = entries[Symbol.iterator]();
        let settled = false;
        let timer: ReturnType<typeof setTimeout>;
        const send = (message: ArchiveRequest) => worker.postMessage(message);

        function finish(error?: unknown, bytes?: ArrayBuffer) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            signal?.removeEventListener('abort', cancel);
            worker.terminate();
            if (bytes) resolve(new Blob([bytes], { type: 'application/epub+zip' }));
            else reject(error ?? new Error('Archive worker failed.'));
        }

        function cancel() {
            clearTimeout(timer);
            try {
                send({ kind: 'cancel' });
                timer = setTimeout(() => finish(signal?.reason), 5000);
            } catch (error) {
                finish(error);
            }
        }

        function deadline() {
            clearTimeout(timer);
            timer = setTimeout(cancel, 60000);
        }

        worker.onerror = () => finish(new Error('Archive worker is unavailable.'));
        worker.onmessageerror = () => cancel();
        worker.onmessage = ({ data }: MessageEvent<ArchiveResponse>) => {
            if (settled) return;
            if (signal?.aborted && data.kind === 'next') return;
            if (data.kind === 'failed') finish(signal?.reason);
            else if (data.kind === 'done') finish(undefined, data.bytes);
            else if (data.kind === 'next') {
                deadline();
                try {
                    const next = iterator.next();
                    if (next.done) send({ kind: 'end' });
                    else send({ kind: 'entry', entry: next.value });
                } catch (error) {
                    cancel();
                }
            }
        };
        signal?.addEventListener('abort', cancel, { once: true });
        timer = setTimeout(cancel, 5000);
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

export function createArchiveBuilder(workerURL: string): ArchiveBuilder {
    return async (entries, now, signal) => {
        signal?.throwIfAborted();
        if (isExtensionOrigin(new URL(workerURL).protocol)) {
            try {
                return await archiveInWorker(
                    new Worker(workerURL, { type: 'module' }),
                    entries(),
                    now,
                    signal,
                );
            } catch {
                signal?.throwIfAborted();
            }
        }
        return buildZip(entries(), now, signal);
    };
}
