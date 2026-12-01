import { downloadResource, resourceURL, type FetchAsset } from '../resource.ts';
import type { MessageSender } from './browser.ts';

export const readerOrigin = 'https://weread.qq.com';

export function isReaderSender(sender: MessageSender | undefined, extensionId: string) {
    const url = URL.parse(sender?.url ?? '');
    return (
        sender?.id === extensionId &&
        url?.origin === readerOrigin &&
        url.pathname.startsWith('/web/reader/') &&
        sender.frameId === 0
    );
}

export function authorizedFetch(
    contains: (permissions: { origins: string[] }) => Promise<boolean>,
    download: FetchAsset = downloadResource,
): FetchAsset {
    return async (url, limit, signal) => {
        const address = resourceURL(url);
        if (!address) return { status: 'policy' };
        signal.throwIfAborted();
        try {
            if (!(await contains({ origins: [new URL(address).origin + '/*'] })))
                return { status: 'permission' };
        } catch {
            return { status: 'permission' };
        }
        signal.throwIfAborted();
        return download(address, limit, signal);
    };
}
