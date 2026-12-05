import { validResourceLimit } from '../resource.ts';
import { transferOverhead } from './transfer.ts';

export function createTransferBudget(maxBytes = 128 * 1024 * 1024, maxSessions = 32) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0)
        throw new RangeError('Invalid transfer budget.');
    if (!Number.isSafeInteger(maxSessions) || maxSessions < 1)
        throw new RangeError('Invalid transfer session limit.');
    let reserved = 0;
    let sessions = 0;
    const pending = new Set<() => boolean>();

    function pump() {
        for (const resume of pending) {
            if (!resume()) break;
        }
    }

    function reserve(limit: number) {
        if (!validResourceLimit(limit)) return;
        const bytes = limit * 2 + transferOverhead;
        if (reserved + bytes > maxBytes || sessions >= maxSessions) return;
        reserved += bytes;
        sessions++;
        let released = false;
        return () => {
            if (released) return;
            released = true;
            reserved -= bytes;
            sessions--;
            pump();
        };
    }

    async function acquire(limit: number, signal: AbortSignal) {
        signal.throwIfAborted();
        if (!validResourceLimit(limit) || limit * 2 + transferOverhead > maxBytes) return;
        if (!pending.size) {
            const release = reserve(limit);
            if (release) return release;
        }
        if (pending.size >= maxSessions) return;
        return new Promise<ReturnType<typeof reserve>>((resolve, reject) => {
            function finish() {
                pending.delete(resume);
                signal.removeEventListener('abort', cancel);
            }
            function cancel() {
                finish();
                reject(signal.reason);
                pump();
            }
            function resume() {
                const release = reserve(limit);
                if (!release) return false;
                finish();
                resolve(release);
                return true;
            }
            pending.add(resume);
            signal.addEventListener('abort', cancel, { once: true });
        });
    }

    return { acquire, reserve };
}

export type TransferBudget = ReturnType<typeof createTransferBudget>;
