// Size budgets of the SDK and studio files, minified and gzipped. Every built script needs one.
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const KB = 1024;
const sdk = {
  'fnara.js': 15 * KB,
  'fnara.mjs': 15 * KB,
  // Loaded only when a page needs one.
  'fnara-tour.js': 9 * KB,
  'fnara-announcement.js': 8 * KB,
  'fnara-survey.js': 8 * KB,
  'fnara-checklist.js': 8 * KB,
  'fnara-hotspot.js': 8 * KB,
  'fnara-resource-center.js': 6 * KB,
  // Loaded when someone presses the button of the resource center.
  'fnara-resource-panel.js': 12 * KB,
  // The live preview of the dashboard. No visitor loads it.
  'fnara-preview.js': 9 * KB,
};
const budgetsOf = {
  'apps/sdk/dist': sdk,
  // Loaded only for a member who opened a studio link.
  'apps/studio/dist': { 'fnara-studio.js': 30 * KB },
};

let failed = false;
for (const [dist, budgets] of Object.entries(budgetsOf)) {
  const built = readdirSync(dist).filter((f) => /\.m?js$/.test(f));
  for (const f of new Set([...Object.keys(budgets), ...built])) {
    const budget = budgets[f];
    const size = built.includes(f) ? gzipSync(readFileSync(`${dist}/${f}`)).length : undefined;
    const ok = size !== undefined && size <= budget;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${dist}/${f}: ${size === undefined ? 'not built' : `${size} B gzip`} (budget ${budget === undefined ? 'missing' : `${budget} B`})`);
    if (!ok) failed = true;
  }
}
process.exit(failed ? 1 : 0);
