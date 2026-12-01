import { join } from 'node:path';

interface PackageManifest {
    version: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
}

export async function readPackage() {
    const manifest: PackageManifest = await Bun.file('package.json').json();
    if (
        Object.keys(manifest.dependencies ?? {}).length ||
        Object.keys(manifest.optionalDependencies ?? {}).length ||
        Object.keys(manifest.peerDependencies ?? {}).length
    ) {
        throw new Error('The extension must have zero runtime dependencies.');
    }
    for (const [name, tag] of Object.entries(manifest.devDependencies ?? {})) {
        if (tag !== 'latest') throw new Error(name + ' must use the latest tag.');
    }
    return manifest;
}

export function isAllowedVersion(name: string, version: string) {
    const stable = /^\d+\.\d+\.\d+(?:\+[0-9A-Za-z.-]+)?$/.test(version);
    const approvedBeta =
        name === 'tsrs' && /^\d+\.\d+\.\d+-beta(?:\.\d+)?(?:\.tsrs\d+)?$/.test(version);
    return stable || approvedBeta;
}

export async function checkDependencies() {
    const manifest = await readPackage();
    for (const name of Object.keys(manifest.devDependencies ?? {})) {
        const installed: { version: string } = await Bun.file(
            join('node_modules', name, 'package.json'),
        ).json();
        if (!isAllowedVersion(name, installed.version)) {
            throw new Error(name + ' resolved to an unsupported version: ' + installed.version);
        }
        console.log(name + '@' + installed.version);
    }
    return manifest;
}
