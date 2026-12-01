import { spyOn } from 'bun:test';

export function mockFetch(handler: (url: string, init: RequestInit) => Promise<Response>) {
    const implementation = Object.assign(
        (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
            handler(
                typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
                init ?? {},
            ),
        {
            preconnect() {
                throw new Error('Unexpected fetch.preconnect during a unit test.');
            },
        },
    );
    return spyOn(globalThis, 'fetch').mockImplementation(implementation);
}
