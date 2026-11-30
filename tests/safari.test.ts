import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempDisposable, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'rolldown';
import { safariTarget } from '../rolldown.config.ts';

async function command<T>(path: string, method = 'POST', body?: object) {
    const response = await fetch('http://127.0.0.1:4444' + path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(60000),
    });
    const result = (await response.json()) as { value: T };
    if (!response.ok) throw new Error(JSON.stringify(result.value));
    return result.value;
}

await using workspace = await mkdtempDisposable(join(tmpdir(), 'bookexport-safari-'));
const bundle = join(workspace.path, 'fixture.js');
await build({
    input: 'tests/fixtures/safari.ts',
    platform: 'browser',
    transform: { target: safariTarget },
    moduleTypes: { '.css': 'text' },
    output: { file: bundle, format: 'es' },
});
const code = await readFile(bundle);
const server = createServer((request, response) => {
    if (request.url === '/fixture.js') {
        response.setHeader('Content-Type', 'text/javascript');
        response.end(code);
    } else {
        response.setHeader('Content-Type', 'text/html');
        response.end('<!doctype html><title>BookExport Safari Fixture</title>');
    }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
let session = '';
try {
    const result = await command<{ sessionId: string }>('/session', 'POST', {
        capabilities: { alwaysMatch: { browserName: 'safari' } },
    });
    session = '/session/' + result.sessionId;
    await command(session + '/url', 'POST', { url: 'http://127.0.0.1:' + address.port });
    await command(session + '/timeouts', 'POST', { script: 30000 });
    const output = await command<{ data?: string; error?: string }>(
        session + '/execute/async',
        'POST',
        {
            script: "const done = arguments[arguments.length - 1]; import('/fixture.js').then(m => m.buildFixture()).then(data => done({data}), error => done({error: String(error)}));",
            args: [],
        },
    );
    assert.ok(output.data, output.error);
    const epub = join(workspace.path, 'fixture.epub');
    await writeFile(epub, Uint8Array.fromBase64(output.data));
    execFileSync('epubcheck', ['--failonwarnings', epub], { stdio: 'inherit' });
    console.log('Safari WebKit download panel and EPUB fixtures passed.');
} finally {
    try {
        if (session) await command(session, 'DELETE');
    } finally {
        server.close();
    }
}
