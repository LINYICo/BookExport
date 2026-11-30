import { watch as watchFiles } from 'node:fs';
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { build, watch } from 'rolldown';
import config from '../rolldown.config.ts';

const output = 'extension';

async function syncStatic() {
    const pkg: { version: string } = JSON.parse(await readFile('package.json', 'utf8'));
    const version = pkg.version;
    if (
        !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version) ||
        version === '0.0.0' ||
        version.split('.').some((part) => Number(part) > 65535)
    ) {
        throw new Error('Invalid extension version in package.json.');
    }
    const template: object = JSON.parse(await readFile('public/manifest.json', 'utf8'));
    const icons = join(output, 'icons');
    await rm(icons, { recursive: true, force: true });
    await cp('public/icons', icons, {
        recursive: true,
        filter: (path) => basename(path) !== '.DS_Store',
    });
    await cp('LICENSE', join(output, 'LICENSE'));
    const manifest = join(output, 'manifest.json');
    const temporary = manifest + '.tmp';
    await writeFile(temporary, JSON.stringify({ ...template, version }, null, 4) + '\n');
    await rename(temporary, manifest);
}

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await syncStatic();

if (process.argv.includes('--watch')) {
    let pending = Promise.resolve();
    function scheduleSync() {
        pending = pending
            .then(syncStatic)
            .catch((error: unknown) => console.error('Could not sync extension files', error));
    }
    watchFiles('public', { recursive: true }, (_, name) => {
        if (name && basename(name) !== '.DS_Store') scheduleSync();
    });
    // Watch the directory so atomic replacements of package.json are also detected.
    watchFiles('.', (_, name) => {
        if (name === 'package.json' || name === 'LICENSE') scheduleSync();
    });
    const watcher = watch(config);
    watcher.on('event', (event) => {
        if (event.code === 'ERROR') console.error(event.error);
        if (event.code === 'END') console.log('BookExport rebuilt.');
    });
} else {
    for (const entry of config) await build(entry);
}
