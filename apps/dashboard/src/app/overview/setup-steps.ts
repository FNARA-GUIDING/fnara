import type { GuideListItem } from '@fnara/contracts';

export interface SetupStep {
  title: string;
  text: string;
  done: boolean;
  action: string;
  /** After the workspace. */
  page: string;
  query?: Record<string, string>;
}

/** What a new workspace needs before people see a guide, in the order that works best. */
export function setupSteps({ website, guides, heard }: { website: string | null; guides: Pick<GuideListItem, 'stage'>[]; heard: boolean }): SetupStep[] {
  return [
    { title: 'Allow your website', text: 'We only take results from websites on your list.', done: website !== null, action: 'Allow it', page: 'settings/websites' },
    { title: 'Add the snippet to your site', text: 'Done as soon as the first person opens a page that has it.', done: heard, action: 'Get the snippet', page: 'install' },
    { title: 'Make a guide', text: 'Start from one of six types.', done: guides.length > 0, action: 'Make one', page: 'guides' },
    {
      title: 'Publish it',
      text: 'Drafts are only for your team.',
      // Paused ones were live before.
      done: guides.some(({ stage }) => stage === 'published' || stage === 'paused'),
      action: 'See your drafts',
      page: 'guides',
      query: { show: 'draft' },
    },
  ];
}
