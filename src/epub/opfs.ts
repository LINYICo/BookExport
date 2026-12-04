import { writeZip, type ZipEntry } from './zip.ts';

async function writeArchive(
    root: FileSystemDirectoryHandle,
    name: string,
    entries: AsyncIterable<ZipEntry>,
    now: number,
    signal: AbortSignal,
) {
    signal.throwIfAborted();
    const file = await root.getFileHandle(name, { create: true });
    let stream: FileSystemWritableFileStream | undefined;
    try {
        signal.throwIfAborted();
        stream = await file.createWritable();
        signal.throwIfAborted();
        const output = stream;
        await writeZip(entries, now, (part) => output.write(part), signal);
        signal.throwIfAborted();
        await output.close();
        stream = undefined;
        signal.throwIfAborted();
        const bytes = await (await file.getFile()).arrayBuffer();
        signal.throwIfAborted();
        return bytes;
    } finally {
        await stream?.abort().catch(() => {});
        await root.removeEntry(name).catch(() => {});
    }
}

export async function writeOpfsArchive(
    root: FileSystemDirectoryHandle,
    entries: AsyncIterable<ZipEntry>,
    now: number,
    signal: AbortSignal,
    locks?: LockManager,
) {
    signal.throwIfAborted();
    const name = 'bookexport-' + crypto.randomUUID() + '.epub';
    const write = () => writeArchive(root, name, entries, now, signal);
    if (!locks) return write();

    for await (const file of root.values()) {
        signal.throwIfAborted();
        if (
            file.kind !== 'file' ||
            !/^bookexport-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.epub$/.test(file.name)
        )
            continue;
        await locks.request(file.name, { ifAvailable: true }, async (lock) => {
            if (lock) await root.removeEntry(file.name).catch(() => {});
        });
    }
    return locks.request(name, { signal }, write);
}
