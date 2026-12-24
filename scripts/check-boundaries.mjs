// Fails when sdk, studio or targeting (which ships inside the SDK) import anything beyond their allowed packages,
// or when another package imports ui-primitives.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';

const ALLOWED = {
  'apps/sdk/src': ['@fnara/contracts', '@fnara/ui-primitives', '@fnara/targeting'],
  'apps/studio/src': ['@fnara/contracts', '@fnara/ui-primitives'],
  'packages/targeting/src': ['@fnara/contracts'],
};
const importRe = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)/g;

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? (n === 'node_modules' ? [] : walk(p)) : ['.ts', '.mjs', '.js'].includes(extname(p)) && !/\.(test|spec)\./.test(n) ? [p] : [];
  });
}

const specs = (file) => [...readFileSync(file, 'utf8').matchAll(importRe)].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4]);
const errors = [];

for (const [file, allowed] of Object.entries(ALLOWED).flatMap(([root, allowed]) => walk(root).map((file) => [file, allowed]))) {
  for (const s of specs(file)) {
    if (s.startsWith('.')) continue;
    if (s.startsWith('node:')) { errors.push(`${file}: Node built-in "${s}" not allowed`); continue; }
    if (s.startsWith('@fnara/contracts/schemas')) { errors.push(`${file}: "${s}" pulls Zod into the bundle`); continue; }
    if (!allowed.includes(s)) errors.push(`${file}: import "${s}" is outside the allowed set`);
  }
}

for (const file of ['apps/api/src', 'apps/dashboard/src', 'packages/contracts/src'].flatMap(walk)) {
  for (const s of specs(file)) if (s.startsWith('@fnara/ui-primitives')) errors.push(`${file}: only sdk and studio may use ui-primitives`);
}

if (errors.length) {
  console.error('Boundary violations:\n' + errors.join('\n'));
  process.exit(1);
}
console.log('Boundaries OK');
