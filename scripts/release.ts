import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rename, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const manifest: {
    name: string;
    version: string;
    manifest_version: number;
    browser_specific_settings: { safari: { strict_min_version: string } };
    background: { service_worker: string };
    content_scripts: { js: string[] }[];
    icons: Record<string, string>;
    action: { default_icon: Record<string, string> };
} = JSON.parse(await readFile('extension/manifest.json', 'utf8'));
const pkg: {
    version: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
} = JSON.parse(await readFile('package.json', 'utf8'));
if (
    Object.keys(pkg.dependencies ?? {}).length ||
    Object.keys(pkg.optionalDependencies ?? {}).length ||
    Object.keys(pkg.peerDependencies ?? {}).length ||
    Object.values(pkg.devDependencies ?? {}).some((version) => version !== 'latest')
) {
    throw new Error('Expected zero runtime dependencies and latest development dependencies.');
}

if (manifest.version !== pkg.version || manifest.name !== 'BookExport')
    throw new Error('Manifest and package versions must match.');

if (
    manifest.manifest_version !== 3 ||
    manifest.browser_specific_settings?.safari?.strict_min_version !== '27.0'
)
    throw new Error('Expected a Safari 27+ Manifest V3 extension.');

const files = new Set([
    'LICENSE',
    'manifest.json',
    manifest.background.service_worker,
    ...manifest.content_scripts.flatMap(({ js }) => js),
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
]);
for (const file of files) {
    if (!/^(?:LICENSE|manifest\.json|(?:background|content)\.js|icons\/icon\d+\.png)$/.test(file))
        throw new Error('Unexpected release file: ' + file);
    const info = await stat(join('extension', file));
    if (!info.isFile() || !info.size) throw new Error('Missing or empty release file: ' + file);
}

const archive = resolve('BookExport.zip');
const staging = await mkdtemp(resolve('.bookexport-release-'));
try {
    const zip = join(staging, 'BookExport.zip');
    execFileSync('zip', ['-q', '-X', zip, ...files], { cwd: 'extension' });
    execFileSync('unzip', ['-tq', zip], { stdio: 'inherit' });
    const entries = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' })
        .trim()
        .split('\n');
    if (entries.length !== files.size || entries.some((file) => !files.has(file)))
        throw new Error('Release ZIP contains unexpected files.');
    await rename(zip, archive);
    console.log(archive);
} finally {
    await rm(staging, { recursive: true, force: true });
}
