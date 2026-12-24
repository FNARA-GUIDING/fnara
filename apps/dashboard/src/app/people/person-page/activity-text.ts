import type { PersonActivity } from '@fnara/contracts';

/** What the person did, before the name of the guide or article. */
const DID: Record<Exclude<PersonActivity['type'], 'custom'>, string> = {
  guide_shown: 'Saw',
  step_viewed: 'Went to a step of',
  guide_completed: 'Completed',
  guide_dismissed: 'Closed',
  guide_lost: 'An element was not found for',
  checklist_item_completed: 'Finished an item of',
  hotspot_opened: 'Opened a hotspot of',
  survey_answered: 'Answered a question of',
  resource_clicked: 'Clicked something in',
  article_viewed: 'Read',
};

export function activityText({ type, item, name }: Pick<PersonActivity, 'type' | 'item' | 'name'>): string {
  if (type === 'custom') return `Your site sent “${name ?? ''}”`;
  return `${DID[type]} ${item?.name ?? (type === 'article_viewed' ? 'an article that was deleted' : 'a guide that was deleted')}`;
}
