import { createEbookExport } from './export.ts';
import { fetchResource, transferOverhead } from './safari/messaging.ts';
import { createDownloadPanel } from './ui/panel.ts';

const readerKey = () => location.pathname + location.search;
let readerPath = readerKey();
let panel: ReturnType<typeof createDownloadPanel> | undefined;
let exporter: ReturnType<typeof createEbookExport> | undefined;

function publish() {
    panel?.render({
        available: readerPath.startsWith('/web/reader/'),
        bookTitle: document.title.replace(/\s*[-–—|｜]\s*\u5fae\u4fe1\u8bfb\u4e66\s*$/, '').trim(),
        ...exporter?.viewState(),
    });
}

browser.runtime.onMessage.addListener((message, sender) => {
    if (
        sender.id !== browser.runtime.id ||
        !message ||
        typeof message !== 'object' ||
        !('type' in message) ||
        message.type !== 'TOGGLE_DOWNLOAD_PANEL'
    )
        return;
    panel ??= createDownloadPanel(() => {
        if (!exporter) {
            const task = createEbookExport({
                win: window,
                fetchAsset: fetchResource,
                resourceTransferOverhead: transferOverhead,
                onStateChange: () => {
                    if (exporter === task) publish();
                },
            });
            exporter = task;
        }
        exporter.toggle();
    });
    if (panel.toggle()) exporter = undefined;
    publish();
});

function resetReader() {
    panel?.close();
    const previous = exporter;
    readerPath = readerKey();
    exporter = undefined;
    if (previous?.viewState().running) previous.toggle();
    publish();
}

function syncReader() {
    if (readerPath !== readerKey()) resetReader();
}

window.navigation.addEventListener('currententrychange', syncReader);
window.addEventListener('pagehide', resetReader);
window.addEventListener('pageshow', syncReader);
