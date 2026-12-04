import { watch as watchFiles } from 'node:fs';
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { rolldown, watch } from 'rolldown';
import config from '../rolldown.config.ts';
import { readPackage } from './dependencies.ts';

const output = 'extension';

async function syncManifest() {
    const pkg = await readPackage();
    const version = pkg.version;
    if (
        !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version) ||
        version === '0.0.0' ||
        version.split('.').some((part) => Number(part) > 65535)
    ) {
        throw new Error('Invalid extension version in package.json.');
    }
    const template: object = JSON.parse(await readFile('public/manifest.json', 'utf8'));
    const manifest = join(output, 'manifest.json');
    const temporary = manifest + '.tmp';
    await writeFile(temporary, JSON.stringify({ ...template, version }, null, 4) + '\n');
    await rename(temporary, manifest);
}

async function syncIcons() {
    const icons = join(output, 'icons');
    await rm(icons, { recursive: true, force: true });
    await cp('public/icons', icons, {
        recursive: true,
        filter: (path) => basename(path) !== '.DS_Store',
    });
}

const syncLicense = () => cp('LICENSE', join(output, 'LICENSE'));
const syncArchiveFrame = () => cp('public/archive.html', join(output, 'archive.html'));

await rm(output, { recursive: true, force: true });
try {
    await mkdir(output, { recursive: true });
    const results = await Promise.allSettled([
        syncManifest(),
        syncIcons(),
        syncLicense(),
        syncArchiveFrame(),
    ]);
    for (const result of results) {
        if (result.status === 'rejected') throw result.reason;
    }
} catch (error) {
    await rm(output, { recursive: true, force: true });
    throw error;
}

if (process.argv.includes('--watch')) {
    let pending = Promise.resolve();
    function scheduleSync(sync: () => Promise<void>) {
        pending = pending
            .then(sync)
            .catch((error: unknown) => console.error('Could not sync extension files', error));
    }
    watchFiles('public', { recursive: true }, (_, name) => {
        if (!name) {
            scheduleSync(syncManifest);
            scheduleSync(syncIcons);
            scheduleSync(syncArchiveFrame);
        } else if (name === 'manifest.json') scheduleSync(syncManifest);
        else if (name === 'archive.html') scheduleSync(syncArchiveFrame);
        else if (basename(name) !== '.DS_Store' && (name === 'icons' || name.startsWith('icons/')))
            scheduleSync(syncIcons);
    });
    watchFiles('.', (_, name) => {
        if (!name || name === 'package.json') scheduleSync(syncManifest);
        if (!name || name === 'LICENSE') scheduleSync(syncLicense);
    });
    const watcher = watch(config);
    watcher.on('event', (event) => {
        if (event.code === 'ERROR') console.error(event.error);
        if (event.code === 'BUNDLE_END') {
            void event.result.close().catch((error: unknown) => console.error(error));
        }
        if (event.code === 'END') console.log('BookExport rebuilt.');
    });
} else {
    try {
        for (const { output: options, ...input } of config) {
            const bundle = await rolldown(input);
            try {
                await bundle.write(options);
            } finally {
                await bundle.close();
            }
        }
    } catch (error) {
        await rm(output, { recursive: true, force: true });
        throw error;
    }
}
