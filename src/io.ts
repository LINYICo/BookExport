export class ByteLimitError extends Error {}

export async function readBoundedParts(response: Response, limit: number, signal: AbortSignal) {
    if (signal.aborted) {
        void response.body?.cancel().catch(() => {});
        signal.throwIfAborted();
    }
    if (!Number.isSafeInteger(limit) || limit < 0) {
        void response.body?.cancel().catch(() => {});
        throw new RangeError('Response size limit must be a nonnegative safe integer.');
    }
    const declared = Number(response.headers.get('content-length'));
    if (declared > limit) {
        void response.body?.cancel().catch(() => {});
        throw new ByteLimitError('Response exceeds the size limit.');
    }

    const reader = response.body?.getReader();
    if (!reader) return { chunks: [], size: 0 };
    const cancel = () => {
        void reader.cancel(signal.reason).catch(() => {});
    };
    signal.addEventListener('abort', cancel, { once: true });
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    let complete = false;
    try {
        while (true) {
            signal.throwIfAborted();
            const chunk = await reader.read();
            if (chunk.done) {
                complete = true;
                break;
            }
            size += chunk.value.byteLength;
            if (size > limit) throw new ByteLimitError('Response exceeds the size limit.');
            chunks.push(chunk.value);
        }
    } finally {
        signal.removeEventListener('abort', cancel);
        if (!complete) void reader.cancel().catch(() => {});
        reader.releaseLock();
    }
    signal.throwIfAborted();
    return { chunks, size };
}

export async function readBounded(response: Response, limit: number, signal: AbortSignal) {
    const { chunks, size } = await readBoundedParts(response, limit, signal);
    signal.throwIfAborted();
    const first = chunks[0];
    if (chunks.length === 1 && first) return first;
    const buffer = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        buffer.set(chunk, offset);
        offset += chunk.length;
    }
    return buffer;
}

export function wait(ms: number, signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        signal.throwIfAborted();
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', cancel);
            resolve();
        }, ms);
        function cancel() {
            clearTimeout(timer);
            signal.removeEventListener('abort', cancel);
            reject(signal.reason);
        }
        signal.addEventListener('abort', cancel, { once: true });
    });
}

export function yieldTask(signal?: AbortSignal) {
    return signal ? wait(0, signal) : new Promise<void>((resolve) => setTimeout(resolve, 0));
}
