import { writeOpfsArchive } from './epub/opfs.ts';
import {
    isExtensionOrigin,
    readArchiveRequest,
    type ArchiveResponse,
} from './epub/worker-protocol.ts';
import type { ZipEntry } from './epub/zip.ts';

interface ArchiveScope {
    location: Location;
    navigator: Navigator;
    postMessage(message: ArchiveResponse, transfer?: Transferable[]): void;
    onmessage: ((event: MessageEvent<unknown>) => void) | null;
}

const scope = globalThis as unknown as ArchiveScope;
const controller = new AbortController();
let started = false;
let pending: ReturnType<typeof Promise.withResolvers<ZipEntry | undefined>> | undefined;

async function* entries(): AsyncIterable<ZipEntry> {
    while (true) {
        controller.signal.throwIfAborted();
        const next = Promise.withResolvers<ZipEntry | undefined>();
        pending = next;
        scope.postMessage({ kind: 'next' });
        const entry = await next.promise;
        pending = undefined;
        controller.signal.throwIfAborted();
        if (!entry) return;
        yield entry;
    }
}

async function run(now: number) {
    try {
        if (!isExtensionOrigin(scope.location.protocol)) throw new Error('Invalid archive origin.');
        const root = await scope.navigator.storage.getDirectory();
        controller.signal.throwIfAborted();
        const bytes = await writeOpfsArchive(
            root,
            entries(),
            now,
            controller.signal,
            scope.navigator.locks,
        );
        scope.postMessage({ kind: 'done', bytes }, [bytes]);
    } catch {
        scope.postMessage({ kind: 'failed' });
    }
}

scope.onmessage = ({ data: message }) => {
    const data = readArchiveRequest(message);
    if (!data || data.kind === 'cancel') {
        controller.abort();
        pending?.resolve(undefined);
    } else if (data.kind === 'start' && !started) {
        started = true;
        void run(data.now);
    } else if (data.kind === 'entry' && pending) pending.resolve(data.entry);
    else if (data.kind === 'end' && pending) pending.resolve(undefined);
};
