import { join } from 'node:path';

const manifest: {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
} = await Bun.file('package.json').json();

if (
    Object.keys(manifest.dependencies ?? {}).length ||
    Object.keys(manifest.optionalDependencies ?? {}).length ||
    Object.keys(manifest.peerDependencies ?? {}).length
) {
    throw new Error('The extension must have zero runtime dependencies.');
}

for (const [name, tag] of Object.entries(manifest.devDependencies ?? {})) {
    if (tag !== 'latest') throw new Error(name + ' must use the latest tag.');
    const installed: { version: string } = await Bun.file(
        join('node_modules', name, 'package.json'),
    ).json();
    const stable = /^\d+\.\d+\.\d+(?:\+[0-9A-Za-z.-]+)?$/.test(installed.version);
    const approvedBeta = name === 'tsrs' && /^\d+\.\d+\.\d+-beta(?:\.tsrs\d+)?$/.test(installed.version);
    if (!stable && !approvedBeta) {
        throw new Error(name + ' resolved to a non-stable version: ' + installed.version);
    }
    console.log(name + '@' + installed.version);
}
