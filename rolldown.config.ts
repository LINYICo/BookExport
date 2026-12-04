import type { OutputOptions, Plugin, RolldownOptions } from 'rolldown';

type ExtensionEntry = RolldownOptions & { output: OutputOptions };

export const safariTarget = 'safari27';

function nativeOnly(): Plugin {
    return {
        name: 'native-only',
        generateBundle(_, bundle) {
            for (const chunk of Object.values(bundle)) {
                if (chunk.type !== 'chunk') continue;
                if (
                    chunk.imports.length ||
                    chunk.dynamicImports.length ||
                    Object.keys(chunk.modules).some((id) =>
                        /(?:^|[/\\])node_modules[/\\]|^(?:bun|node):/.test(id),
                    )
                ) {
                    this.error('Extension bundle contains an external or development dependency.');
                }
            }
        },
    };
}

function entry(
    name: 'content' | 'background' | 'archive-frame' | 'archive-worker',
    format: 'iife' | 'es',
): ExtensionEntry {
    return {
        input: 'src/' + name + '.ts',
        platform: 'browser',
        plugins: [nativeOnly()],
        transform: { target: safariTarget },
        moduleTypes: { '.css': 'text' },
        output: {
            file: 'extension/' + name + '.js',
            format,
            minify: process.argv.includes('--release'),
            sourcemap: process.argv.includes('--watch'),
        },
    };
}

export default [
    entry('content', 'iife'),
    entry('background', 'es'),
    entry('archive-frame', 'es'),
    entry('archive-worker', 'es'),
];
