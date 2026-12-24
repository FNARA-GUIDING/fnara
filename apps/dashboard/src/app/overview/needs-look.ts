import type { NeedsLook } from '@fnara/contracts';
import { people } from '../results/numbers';
import { languageName } from '../settings/languages/language-names';
import type { IconName } from '../ui/icon/icons';

export interface LookRow {
  key: string;
  heading: string;
  text: string;
  icon: IconName;
  /** What the button says. */
  fix: string;
  /** Where it leads, after the workspace. */
  page: string;
}

const list = new Intl.ListFormat('en');

/** What may be wrong with a guide, in words, and the tab where it is repaired. */
export function lookRow(look: NeedsLook): LookRow {
  const page = `guides/${look.guideId}`;
  const heading = look.guideName;
  switch (look.type) {
    case 'missing_element':
      return {
        key: `${look.guideId} ${look.part.id}`,
        heading,
        text: `The element for “${look.part.name}” was not on the page for ${people(look.people)}.`,
        icon: 'crosshair',
        fix: 'Choose the element again',
        page,
      };
    case 'no_views':
      return { key: `${look.guideId} views`, heading, text: 'Nobody saw it. Its audience may be too narrow, or its page may have moved.', icon: 'users', fix: 'Check the audience', page: `${page}/audience` };
    case 'outdated_translation':
      return {
        key: `${look.guideId} languages`,
        heading,
        text: `The text changed after it was translated to ${list.format(look.languages.map(languageName))}.`,
        icon: 'languages',
        fix: 'Update the translation',
        page: `${page}/languages`,
      };
  }
}
