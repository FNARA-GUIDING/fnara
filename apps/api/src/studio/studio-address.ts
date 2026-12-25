const FRAGMENT = 'fnara-studio=';
/** Plain http only where nobody can listen in. */
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

export const isSafePage = ({ protocol, hostname }: URL) => protocol === 'https:' || (protocol === 'http:' && LOCAL.has(hostname));

/**
 * The page with the token in its fragment, which is not sent to a server or in a referrer, so it is in no log there.
 * But a redirect takes it along, also to another website, whose scripts can then read it. A fragment that was there, such
 * as the route of a single-page app, stays in front of it, exactly. A token of an earlier link goes, and so does a text
 * fragment (`:~:`): the browser hides everything behind that from scripts.
 */
export function studioAddress(page: URL, token: string): string {
  const address = new URL(page);
  const [own = ''] = address.hash.slice(1).split(':~:');
  const kept = own.split('&').filter((part) => !part.startsWith(FRAGMENT)).join('&');
  // The setter takes one leading `#` away, so one of ours goes in front: the site's fragment can start with its own.
  address.hash = '#' + (kept ? `${kept}&${FRAGMENT}${token}` : FRAGMENT + token);
  return address.href;
}
