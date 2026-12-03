import { writeZip, type ZipEntry } from './zip.ts';

export async function writeOpfsArchive(
    root: FileSystemDirectoryHandle,
    entries: AsyncIterable<ZipEntry>,
    now: number,
    signal: AbortSignal,
) {
    signal.throwIfAborted();
    const name = 'bookexport-' + crypto.randomUUID() + '.epub';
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
