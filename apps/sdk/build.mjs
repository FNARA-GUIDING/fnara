import { build } from 'esbuild';

const common = { entryPoints: ['src/index.ts'], bundle: true, minify: true, target: 'es2020', legalComments: 'none' };

await build({ ...common, format: 'iife', globalName: 'Fnara', outfile: 'dist/fnara.js' });
await build({ ...common, format: 'esm', outfile: 'dist/fnara.mjs' });
