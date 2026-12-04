import { archiveConnect, archiveTicket } from './safari/archive.ts';
import { readerOrigin } from './safari/authorization.ts';

async function connect(event: MessageEvent<unknown>) {
    if (parent === window || event.source !== parent || event.origin !== readerOrigin) return;
    const ticket = archiveTicket(event.data, archiveConnect);
    const [port] = event.ports;
    if (!ticket || !port || event.ports.length !== 1) return;

    let worker: Worker | undefined;
    try {
        const allowed = await browser.runtime.sendMessage({ type: archiveConnect, ticket });
        if (allowed !== true) throw new Error('Invalid archive ticket.');
        window.removeEventListener('message', onConnection);
        worker = new Worker('./archive-worker.js', { type: 'module' });
        const terminate = () => worker?.terminate();
        window.addEventListener('pagehide', terminate, { once: true });
        worker.onerror = terminate;
        worker.onmessageerror = terminate;
        worker.postMessage(port, [port]);
    } catch {
        worker?.terminate();
        try {
            port.postMessage({ kind: 'failed' });
        } finally {
            port.close();
        }
    }
}

function onConnection(event: MessageEvent<unknown>) {
    void connect(event);
}

window.addEventListener('message', onConnection);
