import { readArchiveRequest, readArchiveResponse } from './epub/worker-protocol.ts';
import { archiveConnect, archiveTicket } from './safari/archive.ts';
import { readerOrigin } from './safari/authorization.ts';

function runArchiveWorker(port: MessagePort) {
    const worker = new Worker('./archive-worker.js', { type: 'module' });
    function close() {
        worker.terminate();
        port.close();
    }

    function fail() {
        port.postMessage({ kind: 'failed' });
        close();
    }

    worker.onerror = fail;
    worker.onmessageerror = fail;
    worker.onmessage = ({ data }: MessageEvent<unknown>) => {
        const message = readArchiveResponse(data);
        if (!message) {
            fail();
            return;
        }
        port.postMessage(message, message.kind === 'done' ? [message.bytes] : []);
        if (message.kind !== 'next') close();
    };
    port.onmessageerror = fail;
    port.onmessage = ({ data }: MessageEvent<unknown>) => {
        const message = readArchiveRequest(data);
        if (!message) {
            worker.postMessage({ kind: 'cancel' });
            return;
        }
        worker.postMessage(message, message.kind === 'entry' ? [message.entry.data.buffer] : []);
    };
    port.postMessage('ready');
}

async function connect(event: MessageEvent<unknown>) {
    if (parent === window || event.source !== parent || event.origin !== readerOrigin) return;
    const ticket = archiveTicket(event.data, archiveConnect);
    const [port] = event.ports;
    if (!ticket || !port || event.ports.length !== 1) return;

    try {
        const allowed = await browser.runtime.sendMessage({ type: archiveConnect, ticket });
        if (allowed !== true) throw new Error('Invalid archive ticket.');
        window.removeEventListener('message', onConnection);
        runArchiveWorker(port);
    } catch {
        port.postMessage({ kind: 'failed' });
        port.close();
    }
}

function onConnection(event: MessageEvent<unknown>) {
    void connect(event);
}

window.addEventListener('message', onConnection);
