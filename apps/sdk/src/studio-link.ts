/** Starts the studio instead of the guides, for a member who opened a studio link. See `docs/studio.md`. */
import type { StudioStart } from '@fnara/contracts';
import { loadScript, origin } from './files.js';
import { tabStorage } from './storage.js';

declare global {
  /** Added by `fnara-studio.js`. */
  var FnaraStudio: { start(options: StudioStart): void } | undefined;
}

/**
 * The last one in the fragment: a hash router has `?` and `&` of its own there. A token is 32 random bytes in base64url,
 * 43 characters: anything else is no link. The snippet asks the same.
 */
const TOKEN = /^(.*)[#&]fnara-studio=([0-9A-Za-z_-]{43})([&?].*)?$/;

/** Takes the token out of the address, and leaves the rest of the site's fragment exactly as it was. */
function takeToken(): string | undefined {
  try {
    const { hash, href } = location;
    const found = TOKEN.exec(hash);
    if (!found) return undefined;
    const [, before = '', token, after = ''] = found;
    const fragment = (before + after).replace(/^[&?]/, '#');
    // The browser's own method: a router or an analytics script that wrapped `history` hears nothing.
    History.prototype.replaceState.call(history, history.state, '', href.slice(0, -hash.length) + fragment);
    return token;
  } catch {
    // Outside a browser.
    return undefined;
  }
}

/** Where the studio keeps the session of this tab, in `sessionStorage`. */
const storageKeyOf = (projectKey: string) => `fnara:${projectKey}:studio`;

export const hasStudioSession = (projectKey: string) => !!tabStorage.get(storageKeyOf(projectKey));

/** Read as soon as the SDK runs. The snippet is earlier still, and then hands its token over (`browser.ts`). */
export const studioLink = { token: takeToken() };

/**
 * False for everyone without a link or a running session: they never load the studio. `otherwise` runs when the
 * studio file cannot be loaded, so that the page still works.
 */
export function startStudio(
  { projectKey, apiUrl, filesUrl = origin.filesUrl, studioUrl }: { projectKey: string; apiUrl?: string; filesUrl?: string; studioUrl?: string },
  otherwise: () => void,
): boolean {
  const storageKey = storageKeyOf(projectKey);
  // The studio runs in the top page only. A frame of the same website shares its session, and stays without guides.
  if (self !== top) return hasStudioSession(projectKey);
  const { token } = studioLink;
  if (token === undefined && !hasStudioSession(projectKey)) return false;
  studioLink.token = undefined;
  const url = studioUrl ?? (filesUrl && filesUrl.replace(/\/?$/, '/') + 'fnara-studio.js');
  if (!url) return false;
  loadScript(url)
    .then(() => FnaraStudio!.start({ projectKey, apiUrl, token, storageKey }))
    .catch(otherwise);
  return true;
}
