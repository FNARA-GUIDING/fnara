const FRAGMENT = 'fnara-studio=';
/** Plain http only where nobody can listen in. */
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

export const isSafePage = ({ protocol, hostname }: URL) => protocol === 'https:' || (protocol === 'http:' && LOCAL.has(hostname));

/**
 * The page with the token in its fragment, which never reaches a server, a log or a referrer. A fragment that was there,
 * such as the route of a single-page app, stays in front of it. A token of an earlier link goes.
 */
export function studioAddress(page: URL, token: string): string {
  const address = new URL(page);
  const kept = address.hash.slice(1).split('&').filter((part) => part && !part.startsWith(FRAGMENT));
  address.hash = [...kept, FRAGMENT + token].join('&');
  return address.href;
}
