import type { Release, ReleasePointer } from '@fnara/contracts';
import { storage } from './storage.js';

const SCHEMA_VERSION = 1;
const TIMEOUT_MS = 10_000;
/** The host page shares the storage quota (about 5 million characters), so a huge release is not stored. */
const MAX_CACHED_CHARS = 1_000_000;

interface CachedRelease {
  url: string;
  release: Release;
}

/**
 * Loads the pointer, then the release it names. Falls back to the last good release.
 * Undefined when there is none.
 */
export async function loadRelease(projectKey: string, pointerUrl: string): Promise<Release | undefined> {
  const key = `fnara:${projectKey}:release`;
  const cached = readCache(key);
  try {
    const { url } = (await fetchJson(pointerUrl)) as Partial<ReleasePointer>;
    // Without this, `fetch` would ask the customer's own site for a page called "undefined".
    if (typeof url !== 'string' || !url) return cached?.release;
    // A release file never changes after upload, so the same address is the same release.
    if (cached?.url === url) return cached.release;
    const release = await fetchJson(url);
    if (!isKnown(release)) return cached?.release;
    const text = JSON.stringify({ url, release } satisfies CachedRelease);
    if (text.length <= MAX_CACHED_CHARS) storage.set(key, text);
    else storage.remove(key);
    return release;
  } catch {
    return cached?.release;
  }
}

function readCache(key: string): CachedRelease | undefined {
  try {
    const cached = JSON.parse(storage.get(key) ?? 'null') as CachedRelease | null;
    return cached && isKnown(cached.release) ? cached : undefined;
  } catch {
    return undefined;
  }
}

/** The publisher checks the whole file. Here only the version counts, and that it is a release at all. */
function isKnown(value: unknown): value is Release {
  const release = value as Partial<Release> | null;
  return release?.schemaVersion === SCHEMA_VERSION && Array.isArray(release.flows);
}

async function fetchJson(url: string): Promise<unknown> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { credentials: 'omit', signal: abort.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}
