import { build } from 'esbuild';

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
