// The Safari Web Extension API surface used by BookExport.
interface ExtensionEvent<Args extends unknown[]> {
    addListener(listener: (...args: Args) => void): void;
    removeListener(listener: (...args: Args) => void): void;
}

export interface MessageSender {
    id?: string;
    url?: string;
    origin?: string;
    frameId?: number;
}

interface Tab {
    id?: number;
    url?: string;
}

export interface Port {
    name: string;
    sender?: MessageSender;
    onMessage: ExtensionEvent<[unknown]>;
    onDisconnect: ExtensionEvent<[]>;
    postMessage(message: unknown): void;
    disconnect(): void;
}

declare global {
    const browser: {
        action: {
            onClicked: ExtensionEvent<[Tab]>;
        };
        runtime: {
            id: string;
            connect(options: { name: string }): Port;
            onConnect: ExtensionEvent<[Port]>;
            onMessage: ExtensionEvent<[unknown, MessageSender]>;
        };
        tabs: {
            sendMessage(
                tabId: number,
                message: unknown,
                options: { frameId: number },
            ): Promise<unknown>;
        };
    };
}
