import { validResourceLimit } from '../resource.ts';
import { transferOverhead } from './transfer.ts';

export function createTransferBudget(maxBytes = 128 * 1024 * 1024, maxSessions = 32) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0)
        throw new RangeError('Invalid transfer budget.');
    if (!Number.isSafeInteger(maxSessions) || maxSessions < 1)
        throw new RangeError('Invalid transfer session limit.');
    let reserved = 0;
    let sessions = 0;

    return {
        reserve(limit: number) {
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
            };
        },
    };
}

export type TransferBudget = ReturnType<typeof createTransferBudget>;
