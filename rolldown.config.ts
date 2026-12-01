import type { OutputOptions, RolldownOptions } from 'rolldown';

type ExtensionEntry = RolldownOptions & { output: OutputOptions };

export const safariTarget = 'safari27';

function entry(name: 'content' | 'background', format: 'iife' | 'es'): ExtensionEntry {
    return {
        input: 'src/' + name + '.ts',
        platform: 'browser',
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

export default [entry('content', 'iife'), entry('background', 'es')];
