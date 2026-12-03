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
