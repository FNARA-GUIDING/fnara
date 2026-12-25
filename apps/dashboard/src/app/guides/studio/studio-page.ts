import { covers } from '@fnara/contracts/schemas';

/** The page to open, as it is typed: one of the allowed websites, and where on it. */
export interface PageChoice {
  /** `https://app.example.com` or `https://*.example.com`. */
  website: string;
  /** For the `*`. */
  subdomain: string;
  path: string;
}

/** Plain http only on this computer, as the API has it. */
const isSafe = ({ protocol, hostname }: URL) => protocol === 'https:' || (protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname));

/** The address to open, or why there is none. */
export function pageAddress({ website, subdomain, path }: PageChoice): { url: string } | { problem: string } {
  let origin = website;
  if (website.includes('*')) {
    const name = subdomain.trim();
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*$/i.test(name)) return { problem: 'Write the subdomain, such as app.' };
    origin = website.replace('*', name);
  }
  const typed = path.trim();
  const wrong = { problem: 'Write the part after the address of the website, such as /trips.' };
  // A whole address that was pasted is fine too, when it is on this website.
  const whole = /^[a-z][a-z0-9+.-]*:/i.test(typed);
  const rest = whole || typed.startsWith('/') ? typed : `/${typed}`;
  if (!URL.canParse(rest, origin)) return wrong;
  const url = new URL(rest, origin);
  // `//other.example` leads elsewhere.
  if (url.origin !== new URL(origin).origin || url.username || url.password) return wrong;
  return isSafe(url) ? { url: url.href } : { problem: 'This website cannot be opened: it needs https, or http on localhost.' };
}

/** The fields for a page that was opened before. Undefined when its website is not allowed any more. */
export function choiceOf(address: string, websites: string[]): PageChoice | undefined {
  if (!URL.canParse(address)) return undefined;
  const url = new URL(address);
  const website = websites.find((allowed) => covers(allowed, url.origin));
  if (!website) return undefined;
  const star = website.indexOf('*');
  return {
    website,
    subdomain: star < 0 ? '' : url.host.slice(0, url.host.length - (website.length - star - 1)),
    path: url.pathname + url.search + url.hash,
  };
}

const key = (workspaceId: string) => `fnara.studio-page.${workspaceId}`;

export function lastPage(workspaceId: string): string {
  try {
    return localStorage.getItem(key(workspaceId)) ?? '';
  } catch {
    return '';
  }
}

export function rememberPage(workspaceId: string, address: string): void {
  try {
    localStorage.setItem(key(workspaceId), address);
  } catch {
    // Then it is asked for again.
  }
}
