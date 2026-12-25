import type { ChecklistFlow, Release, ResourceCenterFlow, ResourceSection } from '@fnara/contracts';
import { publishedUpdates } from './news.js';

export const checklistOf = (release: Release, flowId: string) =>
  release.flows.find((flow): flow is ChecklistFlow => flow.id === flowId && flow.type === 'checklist');

/** What has something to show. A guide that is paused is not in the release, so nothing may lead to it. */
export function sectionsOf(release: Release, { content }: ResourceCenterFlow): ResourceSection[] {
  return content.sections.flatMap((section): ResourceSection[] => {
    switch (section.type) {
      case 'flows': {
        const items = section.items.filter(({ flowId }) => release.flows.some(({ id }) => id === flowId));
        return items.length ? [{ ...section, items }] : [];
      }
      case 'checklist':
        return checklistOf(release, section.flowId) ? [section] : [];
      case 'links':
        return section.items.length ? [section] : [];
      case 'contact':
        return [section];
      case 'articles':
        return release.articles.items.length ? [section] : [];
      case 'updates':
        return publishedUpdates(release).length ? [section] : [];
      default:
        // From a newer release than this SDK.
        return [];
    }
  });
}
