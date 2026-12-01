import { isResourceFailure, type ResourceResponse } from '../resource.ts';

export const chunkSize = 256 * 1024;
export const transferOverhead = chunkSize * 8;
export const transferTimeout = 30000;
export const sessionTimeout = transferTimeout + 5000;

export function readTransferHeader(message: unknown, limit: number): ResourceResponse {
    if (!message || typeof message !== 'object' || !('status' in message))
        return { status: 'unavailable' };
    if (isResourceFailure(message.status)) return { status: message.status };
    if (
        message.status !== 'downloaded' ||
        !('size' in message) ||
        typeof message.size !== 'number' ||
        !Number.isSafeInteger(message.size) ||
        message.size < 0 ||
        message.size > limit
    )
        return { status: 'unavailable' };
    return { status: 'downloaded', data: new Uint8Array(message.size) };
}

export function encodeTransferChunk(data: Uint8Array, offset: number) {
    const end = Math.min(offset + chunkSize, data.length);
    return { offset, chunk: data.subarray(offset, end).toBase64(), end };
}

export function readTransferChunk(data: Uint8Array, offset: number, message: unknown) {
    const length = Math.min(chunkSize, data.length - offset);
    if (
        length <= 0 ||
        !message ||
        typeof message !== 'object' ||
        !('offset' in message) ||
        message.offset !== offset ||
        !('chunk' in message) ||
        typeof message.chunk !== 'string' ||
        message.chunk.length !== Math.ceil(length / 3) * 4
    )
        return;
    try {
        const { read, written } = data
            .subarray(offset, offset + length)
            .setFromBase64(message.chunk, { lastChunkHandling: 'strict' });
        if (read === message.chunk.length && written === length) return offset + length;
    } catch {}
}
