// Fails when sdk/studio import anything beyond @fnara/contracts and @fnara/ui-primitives,
// or when another package imports ui-primitives.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';

const ALLOWED = new Set(['@fnara/contracts', '@fnara/ui-primitives']);
const roots = ['apps/sdk/src', 'apps/studio/src'];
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

for (const file of roots.flatMap(walk)) {
  for (const s of specs(file)) {
    if (s.startsWith('.')) continue;
    if (s.startsWith('node:')) { errors.push(`${file}: Node built-in "${s}" not allowed`); continue; }
    if (s.startsWith('@fnara/contracts/schemas')) { errors.push(`${file}: "${s}" pulls Zod into the bundle`); continue; }
    if (!ALLOWED.has(s)) errors.push(`${file}: import "${s}" is outside the allowed set`);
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
