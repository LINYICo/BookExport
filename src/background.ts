import { resourcePort, serveResource } from './safari/messaging.ts';
import { authorizedFetch, isReaderSender, readerOrigin } from './safari/authorization.ts';
import { createResourceMessages, resourceMessage } from './safari/messages.ts';
import { resourceOrigins } from './resource.ts';

import { createTransferBudget } from './safari/budget.ts';

const budget = createTransferBudget();
const fetchAsset = authorizedFetch((permissions) => browser.permissions.contains(permissions));
const handleResourceMessage = createResourceMessages(fetchAsset, budget);

browser.action.onClicked.addListener((tab) => {
    if (tab.id == null || !tab.url?.startsWith(readerOrigin + '/')) return;
    const tabId = tab.id;
    const openPanel = () =>
        browser.tabs.sendMessage(tabId, { type: 'TOGGLE_DOWNLOAD_PANEL' }, { frameId: 0 });
    const permission = tab.url.startsWith(readerOrigin + '/web/reader/')
        ? browser.permissions.request({ origins: resourceOrigins }).catch(() => false)
        : Promise.resolve(false);
    void permission
        .then(openPanel)
        .catch((error: unknown) =>
            console.debug('[BookExport] Could not open the download panel', error),
        );
});

browser.runtime.onConnect.addListener((port) => {
    if (port.name !== resourcePort || !isReaderSender(port.sender, browser.runtime.id)) {
        port.disconnect();
        return;
    }
    serveResource(port, fetchAsset, budget);
});

browser.runtime.onMessage.addListener((message, sender, respond) => {
    if (
        !message ||
        typeof message !== 'object' ||
        !('type' in message) ||
        message.type !== resourceMessage
    )
        return;
    if (!isReaderSender(sender, browser.runtime.id) || sender.tab?.id == null) {
        respond({ status: 'policy' });
        return;
    }
    const owner = sender.tab.id + ':' + sender.url;
    void handleResourceMessage(message, owner).then(respond, () =>
        respond({ status: 'unavailable' }),
    );
    return true;
});
