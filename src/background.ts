import { resourcePort, serveResource } from './safari/messaging.ts';

const readerOrigin = 'https://weread.qq.com';

browser.action.onClicked.addListener((tab) => {
    if (tab.id == null || !tab.url?.startsWith(readerOrigin + '/')) return;
    void browser.tabs
        .sendMessage(tab.id, { type: 'TOGGLE_DOWNLOAD_PANEL' }, { frameId: 0 })
        .catch((error: unknown) =>
            console.debug('[BookExport] Could not open the download panel', error),
        );
});

browser.runtime.onConnect.addListener((port) => {
    const sender = port.sender;
    const origin = URL.parse(sender?.url ?? sender?.origin ?? '')?.origin;
    if (
        port.name !== resourcePort ||
        origin !== readerOrigin ||
        sender?.id !== browser.runtime.id ||
        sender.frameId !== 0
    ) {
        port.disconnect();
        return;
    }
    serveResource(port);
});
