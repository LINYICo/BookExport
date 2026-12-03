import { transferOverhead } from './transfer.ts';

export function createTransferBudget(maxBytes = 128 * 1024 * 1024, maxSessions = 32) {
    let reserved = 0;
    let sessions = 0;

    return {
        reserve(limit: number) {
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
