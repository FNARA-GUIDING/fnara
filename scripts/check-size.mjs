// SDK budget: 15 KB minified and gzipped.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const BUDGET = 15 * 1024;
let failed = false;
for (const f of ['apps/sdk/dist/fnara.js', 'apps/sdk/dist/fnara.mjs']) {
  const size = gzipSync(readFileSync(f)).length;
  const ok = size <= BUDGET;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${f}: ${size} B gzip (budget ${BUDGET} B)`);
  if (!ok) failed = true;
}
process.exit(failed ? 1 : 0);
