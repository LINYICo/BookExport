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
    tab?: { id?: number };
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
        permissions: {
            contains(permissions: { origins: string[] }): Promise<boolean>;
            request(permissions: { origins: string[] }): Promise<boolean>;
        };
        runtime: {
            id: string;
            connect(options: { name: string }): Port;
            onConnect: ExtensionEvent<[Port]>;
            sendMessage(message: unknown): Promise<unknown>;
            onMessage: {
                addListener(
                    listener: (
                        message: unknown,
                        sender: MessageSender,
                        respond: (response: unknown) => void,
                    ) => boolean | void,
                ): void;
            };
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
