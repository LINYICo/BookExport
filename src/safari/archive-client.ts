import type { ArchiveConnection } from '../epub/worker-client.ts';
import { isExtensionOrigin } from '../epub/worker-protocol.ts';
import { archiveAuthorize, archiveConnect, archiveFrame, archiveStartupMs } from './archive.ts';

export function connectArchiveFrame(signal?: AbortSignal): Promise<ArchiveConnection> {
    const url = new URL(browser.runtime.getURL(archiveFrame));
    if (!isExtensionOrigin(url.protocol) || url.origin === 'null')
        throw new Error('Invalid archive frame origin.');
    const deadline = AbortSignal.timeout(archiveStartupMs);
    const startup = signal ? AbortSignal.any([signal, deadline]) : deadline;
    startup.throwIfAborted();

    const { port1, port2 } = new MessageChannel();
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.src = url.href;
    const ticket = crypto.randomUUID();

    function close() {
        port1.close();
        port2.close();
        frame.remove();
    }

    return new Promise((resolve, reject) => {
        function fail(error: unknown) {
            startup.removeEventListener('abort', abort);
            close();
            reject(error);
        }

        function abort() {
            fail(startup.reason);
        }

        async function connect() {
            if (startup.aborted) return;
            try {
                const allowed = await browser.runtime.sendMessage({
                    type: archiveAuthorize,
                    ticket,
                });
                startup.throwIfAborted();
                if (allowed !== true || !frame.contentWindow)
                    throw new Error('Could not authorize the archive frame.');
                frame.contentWindow.postMessage({ type: archiveConnect, ticket }, url.origin, [
                    port2,
                ]);
            } catch (error) {
                fail(error);
            }
        }

        port1.onmessage = ({ data }: MessageEvent<unknown>) => {
            if (data !== 'ready') {
                fail(new Error('Could not start the archive worker.'));
                return;
            }
            startup.removeEventListener('abort', abort);
            port1.onmessage = null;
            port1.onmessageerror = null;
            resolve({ port: port1, close });
        };
        port1.onmessageerror = () => fail(new Error('Archive frame message is invalid.'));
        startup.addEventListener('abort', abort, { once: true });
        frame.addEventListener('load', () => void connect(), { once: true });
        try {
            document.documentElement.append(frame);
        } catch (error) {
            fail(error);
        }
    });
}
