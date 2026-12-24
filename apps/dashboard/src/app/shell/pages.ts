import type { IconName } from '../ui/icon/icons';

export interface Page {
  /** In the address, after the workspace. */
  path: string;
  label: string;
  icon: IconName;
}

/** The sidebar. The search box finds these too. */
export const NAVIGATION: { heading?: string; pages: Page[] }[] = [
  { pages: [{ path: 'overview', label: 'Overview', icon: 'home' }] },
  {
    heading: 'Guide people',
    pages: [
      { path: 'guides', label: 'Guides', icon: 'guides' },
      { path: 'knowledge', label: 'Knowledge base', icon: 'book' },
      { path: 'updates', label: 'Product updates', icon: 'megaphone' },
    ],
  },
  { pages: [{ path: 'users', label: 'Users', icon: 'users' }] },
  {
    heading: 'Set up',
    pages: [
      { path: 'install', label: 'Install', icon: 'code' },
      { path: 'settings', label: 'Settings', icon: 'settings' },
    ],
  },
];

export const DOCS: Page = { path: 'docs', label: 'Docs', icon: 'help' };
export const PUBLISH: Page = { path: 'publish', label: 'Publish', icon: 'flag' };
