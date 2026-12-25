// The dashboard copies these from the SDK. `ng build` passes without them, and the live preview would then never load.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = resolve(fileURLToPath(import.meta.url), '../../apps/dashboard/node_modules/@fnara/sdk/dist');
const missing = ['fnara-preview.js', 'fnara-preview.version.json'].filter((file) => !existsSync(resolve(dist, file)));
if (missing.length) {
  console.error(`The live preview needs ${missing.join(' and ')} in apps/sdk/dist. Build the SDK first: pnpm --filter @fnara/sdk build`);
  process.exit(1);
}
