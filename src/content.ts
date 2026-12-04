import { createArchiveBuilder } from './epub/worker-client.ts';
import { createEbookExport } from './export.ts';
import { connectArchiveFrame } from './safari/archive-client.ts';
import { fetchResourceByMessage } from './safari/messages.ts';
import { transferOverhead } from './safari/transfer.ts';
import { createDownloadPanel } from './ui/panel.ts';

const readerKey = () => location.pathname + location.search;
let readerPath = readerKey();
let panel: ReturnType<typeof createDownloadPanel> | undefined;
let exporter: ReturnType<typeof createEbookExport> | undefined;

function view() {
    return {
        available: readerPath.startsWith('/web/reader/'),
        bookTitle: document.title.replace(/\s*[-–—|｜]\s*\u5fae\u4fe1\u8bfb\u4e66\s*$/, '').trim(),
        ...exporter?.viewState(),
    };
}

function publish() {
    if (panel?.isOpen()) panel.render(view());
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
    syncReader();
    panel ??= createDownloadPanel(() => {
        if (readerPath !== readerKey()) {
            resetReader();
            return;
        }
        if (!readerPath.startsWith('/web/reader/')) return;
        if (!exporter) {
            const task = createEbookExport({
                win: window,
                fetchAsset: (url, limit, signal) =>
                    fetchResourceByMessage(
                        (message) => browser.runtime.sendMessage(message),
                        url,
                        limit,
                        signal,
                    ),
                archiveBuilder: createArchiveBuilder(connectArchiveFrame),
                resourceTransferOverhead: transferOverhead,
                onStateChange: () => {
                    if (exporter === task) publish();
                },
            });
            exporter = task;
        }
        exporter.toggle();
    });
    if (panel.isOpen()) panel.close();
    else panel.open(view());
});

function resetReader() {
    panel?.close();
    const previous = exporter;
    readerPath = readerKey();
    exporter = undefined;
    if (previous?.viewState().running) previous.toggle();
}

function syncReader() {
    if (readerPath !== readerKey()) resetReader();
}

window.navigation.addEventListener('currententrychange', syncReader);
window.addEventListener('pagehide', resetReader);
window.addEventListener('pageshow', syncReader);
