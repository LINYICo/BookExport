import type { ZipEntry } from './zip.ts';

export type ArchiveRequest =
    | { kind: 'start'; now: number }
    | { kind: 'entry'; entry: ZipEntry }
    | { kind: 'end' }
    | { kind: 'cancel' };

export type ArchiveResponse =
    | { kind: 'next' }
    | { kind: 'done'; bytes: ArrayBuffer }
    | { kind: 'failed' };

export function isExtensionOrigin(protocol: string) {
    return protocol === 'safari-web-extension:' || protocol === 'webkit-extension:';
}

export function readArchiveRequest(value: unknown): ArchiveRequest | undefined {
    if (!value || typeof value !== 'object' || !('kind' in value)) return;
    if (value.kind === 'cancel' || value.kind === 'end') return { kind: value.kind };
    if (value.kind === 'start' && 'now' in value && typeof value.now === 'number') {
        if (Number.isFinite(value.now)) return { kind: 'start', now: value.now };
        return;
    }
    if (value.kind !== 'entry' || !('entry' in value)) return;
    const entry = value.entry;
    if (
        !entry ||
        typeof entry !== 'object' ||
        !('name' in entry) ||
        typeof entry.name !== 'string' ||
        !('data' in entry) ||
        !(entry.data instanceof Uint8Array) ||
        !(entry.data.buffer instanceof ArrayBuffer) ||
        ('compress' in entry && typeof entry.compress !== 'boolean')
    )
        return;
    return {
        kind: 'entry',
        entry: {
            name: entry.name,
            data: entry.data as Uint8Array<ArrayBuffer>,
            ...('compress' in entry ? { compress: entry.compress as boolean } : {}),
        },
    };
}

export function readArchiveResponse(value: unknown): ArchiveResponse | undefined {
    if (!value || typeof value !== 'object' || !('kind' in value)) return;
    if (value.kind === 'next' || value.kind === 'failed') return { kind: value.kind };
    if (value.kind === 'done' && 'bytes' in value && value.bytes instanceof ArrayBuffer) {
        if (value.bytes.byteLength >= 22) return { kind: 'done', bytes: value.bytes };
    }
}

export function serveArchive(
    port: Pick<MessagePort, 'onmessage' | 'onmessageerror' | 'postMessage' | 'close'>,
    write: (
        entries: AsyncIterable<ZipEntry>,
        now: number,
        signal: AbortSignal,
    ) => Promise<ArrayBuffer>,
    close: () => void,
) {
    const controller = new AbortController();
    const { signal } = controller;
    let started = false;
    let closed = false;
    let pending: ReturnType<typeof Promise.withResolvers<ZipEntry | undefined>> | undefined;

    async function* entries(): AsyncIterable<ZipEntry> {
        while (true) {
            signal.throwIfAborted();
            const next = Promise.withResolvers<ZipEntry | undefined>();
            pending = next;
            port.postMessage({ kind: 'next' });
            const entry = await next.promise;
            pending = undefined;
            signal.throwIfAborted();
            if (!entry) return;
            yield entry;
        }
    }

    function finish() {
        if (closed) return;
        closed = true;
        port.onmessage = null;
        port.onmessageerror = null;
        port.close();
        close();
    }

    function cancel() {
        if (closed) return;
        controller.abort();
        pending?.resolve(undefined);
        pending = undefined;
        if (!started) {
            try {
                port.postMessage({ kind: 'failed' });
            } finally {
                finish();
            }
        }
    }

    async function run(now: number) {
        try {
            const bytes = await write(entries(), now, signal);
            signal.throwIfAborted();
            port.postMessage({ kind: 'done', bytes }, [bytes]);
        } catch {
            try {
                port.postMessage({ kind: 'failed' });
            } catch {}
        } finally {
            finish();
        }
    }

    port.onmessageerror = cancel;
    port.onmessage = ({ data }: MessageEvent<unknown>) => {
        if (closed) return;
        const message = readArchiveRequest(data);
        if (message?.kind === 'start' && !started) {
            started = true;
            void run(message.now);
        } else if (pending && (message?.kind === 'entry' || message?.kind === 'end')) {
            const next = pending;
            pending = undefined;
            next.resolve(message.kind === 'entry' ? message.entry : undefined);
        } else cancel();
    };
    port.postMessage('ready');
}
