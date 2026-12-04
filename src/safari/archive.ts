export const archiveFrame = 'archive.html';
export const archiveConnect = 'BOOKEXPORT_ARCHIVE_CONNECT';
export const archiveAuthorize = 'BOOKEXPORT_ARCHIVE_AUTHORIZE';
export const archiveStartupMs = 5000;

export function archiveTicket(value: unknown, type: string) {
    if (
        value &&
        typeof value === 'object' &&
        'type' in value &&
        value.type === type &&
        'ticket' in value &&
        typeof value.ticket === 'string' &&
        /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value.ticket)
    )
        return value.ticket;
}
