#!/usr/bin/env node
// Starts the local Supabase stack, runs the migrate step (migrations + seed) and says whether it worked.
// `docker compose up -d` alone returns before migrations run and never reports a failure.
//   node scripts/dev-db.mjs            start (or update) the stack
//   node scripts/dev-db.mjs --reset    wipe volumes first, then start
//   node scripts/dev-db.mjs --stop     stop the stack, keep the data
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const compose = resolve(dirname(fileURLToPath(import.meta.url)), '../docker/docker-compose.dev.yml');
const run = (args, opts = {}) => spawnSync('docker', ['compose', '-f', compose, ...args], { stdio: 'inherit', ...opts });
const fail = (msg) => {
  console.error(`\ndev:db: ${msg}`);
  process.exit(1);
};

if (spawnSync('docker', ['info'], { stdio: 'ignore' }).status !== 0) {
  fail('Docker is not running. Start Docker Desktop and try again.');
}

const flag = process.argv[2];
if (flag === '--stop') {
  process.exit(run(['down']).status ?? 1);
}
if (flag === '--reset' && run(['down', '-v']).status !== 0) fail('could not remove the old stack.');

// Services first (migrate is scaled to 0 so it does not race the run below), then migrate in the foreground
// on every start, so a migration pulled from git is applied too.
if (run(['up', '-d', '--wait', '--scale', 'migrate=0']).status !== 0) {
  fail('the stack did not start. Is a port (54321 to 54323) already in use? Try: docker compose -f docker/docker-compose.dev.yml logs');
}

console.log('\nApplying migrations and seed...');
if (run(['run', '--rm', '--no-deps', 'migrate']).status !== 0) {
  fail('migrations or seed failed (log above). Studio will show no tables until this is fixed.');
}

console.log(`
Local Supabase is ready.
  API gateway  http://127.0.0.1:54321
  Studio       http://127.0.0.1:54323
  Dev account  dev@fnara.local / password123
`);
