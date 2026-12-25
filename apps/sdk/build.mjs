import { createHash } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const common = { bundle: true, minify: true, target: 'es2020', legalComments: 'none' };
const separate = { tour: 'tour', announcement: 'announcement', survey: 'survey', checklist: 'checklist', hotspot: 'hotspot', resource_center: 'resource-center', resource_panel: 'resource-panel' };

await rm('dist', { recursive: true, force: true });
await build({ ...common, entryPoints: ['src/browser.ts'], format: 'iife', outfile: 'dist/fnara.js' });
await build({ ...common, entryPoints: ['src/index.ts'], format: 'esm', outfile: 'dist/fnara.mjs' });

// Loaded by the core when a page needs one (`src/players.ts`). Each needs a budget in `scripts/check-size.mjs`.
for (const [type, name] of Object.entries(separate)) {
  await build({
    ...common,
    entryPoints: [`src/parts/${name}.ts`],
    format: 'iife',
    globalName: `FnaraParts.${type}`,
    outfile: `dist/fnara-${name}.js`,
  });
}

// The live preview of the dashboard. The core never loads it, so no visitor downloads it.
await build({ ...common, entryPoints: ['src/parts/preview.ts'], format: 'iife', globalName: 'FnaraPreview', outfile: 'dist/fnara-preview.js' });
// The dashboard copies the file, and adds this to its address so that a browser never takes an old one from its cache.
const version = createHash('sha256').update(await readFile('dist/fnara-preview.js')).digest('hex').slice(0, 16);
await writeFile('dist/fnara-preview.version.json', JSON.stringify({ version }));
