import { watch as watchFiles } from 'node:fs';
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { rolldown, watch } from 'rolldown';
import config from '../rolldown.config.ts';

const output = 'extension';

async function syncManifest() {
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

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await Promise.all([syncManifest(), syncIcons(), syncLicense()]);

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
        } else if (name === 'manifest.json') scheduleSync(syncManifest);
        else if (basename(name) !== '.DS_Store' && (name === 'icons' || name.startsWith('icons/')))
            scheduleSync(syncIcons);
    });
    // Watch the directory so atomic replacements of package.json are also detected.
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
    for (const { output: options, ...input } of config) {
        const bundle = await rolldown(input);
        try {
            const result = await bundle.write(options);
            for (const chunk of result.output) {
                if (chunk.type !== 'chunk') continue;
                if (
                    chunk.imports.length ||
                    chunk.dynamicImports.length ||
                    Object.keys(chunk.modules).some((id) =>
                        /(?:^|[/\\])node_modules[/\\]|^(?:bun|node):/.test(id),
                    )
                ) {
                    throw new Error(
                        'Extension bundle contains an external or development dependency.',
                    );
                }
            }
        } finally {
            await bundle.close();
        }
    }
}
