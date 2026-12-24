import { covers } from '@fnara/contracts/schemas';
import { websiteName } from '../../core/workspaces/workspaces';

/**
 * What stops when a website leaves the list. The API then refuses its results and sign-ins, but the guides come from a
 * public file that every site can read (docs/publishing.md), so they stay until the snippet is gone.
 */
export function whatStops(origin: string, allowed: string[]): string {
  const name = websiteName(origin);
  const other = allowed.find((website) => website !== origin && covers(website, origin));
  if (other) return `Nothing changes for ${name}: ${websiteName(other)} allows it too.`;
  const where = origin.includes('*') ? 'Websites that only this entry allows' : name;
  return (
    `${where}: within a minute we stop counting what people do there, and what they saw no longer follows them to other devices.\n\n` +
    'Guides keep showing there until you take the snippet off the site. Results you already have stay.'
  );
}
