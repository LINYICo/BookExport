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
