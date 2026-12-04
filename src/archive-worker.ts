import { writeOpfsArchive } from './epub/opfs.ts';
import { isExtensionOrigin, serveArchive } from './epub/worker-protocol.ts';

interface ArchiveScope {
    location: Location;
    navigator: Navigator;
    close(): void;
    onmessage: ((event: MessageEvent<unknown>) => void) | null;
}

const scope = globalThis as unknown as ArchiveScope;
scope.onmessage = ({ data }) => {
    if (!(data instanceof MessagePort) || !isExtensionOrigin(scope.location.protocol)) return;
    scope.onmessage = null;
    serveArchive(
        data,
        async (entries, now, signal) =>
            writeOpfsArchive(
                await scope.navigator.storage.getDirectory(),
                entries,
                now,
                signal,
                scope.navigator.locks,
            ),
        () => scope.close(),
    );
};
