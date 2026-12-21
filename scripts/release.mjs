// Bumps the root version and folds "## [Unreleased]" in CHANGELOG.md into a dated release entry.
// Usage: node scripts/release.mjs --bump <patch|minor|major> [--dry-run] [--notes-file <path>]
// Writes package.json and CHANGELOG.md unless --dry-run. Git, deploys and tags are left to the workflow.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function bumpVersion(current, bump) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(current);
  if (!m) throw new Error(`Version "${current}" is not plain MAJOR.MINOR.PATCH`);
  let [major, minor, patch] = m.slice(1).map(Number);
  if (bump === 'major') { major += 1; minor = 0; patch = 0; }
  else if (bump === 'minor') { minor += 1; patch = 0; }
  else if (bump === 'patch') { patch += 1; }
  else throw new Error(`Unknown bump "${bump}". Use patch, minor or major`);
  return `${major}.${minor}.${patch}`;
}

export function foldChangelog(text, version, date) {
  const heading = /^## \[Unreleased\][^\n]*\n/m.exec(text);
  if (!heading) throw new Error('CHANGELOG.md has no "## [Unreleased]" heading');
  const rest = text.slice(heading.index + heading[0].length);
  const next = rest.search(/^## \[/m);
  const body = (next === -1 ? rest : rest.slice(0, next)).trim();
  if (!/^\s*[-*] \S/m.test(body)) throw new Error('Nothing to release: "## [Unreleased]" has no list items');
  const before = text.slice(0, heading.index);
  const after = next === -1 ? '' : rest.slice(next);
  const out = `${before}## [Unreleased]\n\n## [${version}] - ${date}\n\n${body}\n\n${after}`.replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
  return { text: out, notes: body + '\n' };
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}

function main() {
  const bump = arg('--bump');
  const dryRun = process.argv.includes('--dry-run');
  const notesFile = arg('--notes-file');
  if (!bump) throw new Error('Pass --bump patch|minor|major');

  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  const version = bumpVersion(pkg.version, bump);
  if (!existsSync('CHANGELOG.md')) throw new Error('CHANGELOG.md not found');
  const { text, notes } = foldChangelog(readFileSync('CHANGELOG.md', 'utf8'), version, new Date().toISOString().slice(0, 10));

  console.log(`${pkg.version} -> ${version}${dryRun ? ' (dry run, nothing written)' : ''}\n\nRelease notes:\n${notes}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`);
  if (dryRun) return;

  pkg.version = version;
  writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');
  writeFileSync('CHANGELOG.md', text);
  if (notesFile) writeFileSync(notesFile, notes);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (e) { console.error(`Release failed: ${e.message}`); process.exit(1); }
}
