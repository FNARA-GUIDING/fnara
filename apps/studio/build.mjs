import { build } from 'esbuild';

// Loaded by the SDK from the folder of its other files, as a script, like they are.
await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  minify: true,
  target: 'es2020',
  format: 'iife',
  globalName: 'FnaraStudio',
  legalComments: 'none',
  outfile: 'dist/fnara-studio.js',
});
