import type { GuideSummary } from '@fnara/contracts';

export interface LinkProblem {
  /** In a few words, for a list. */
  short: string;
  text: string;
  /** Publishing goes on all the same. */
  allowed?: true;
}

/** Why a link to a guide does not work now, by the rules of the check before publishing (`linkProblem` in the API). */
export function linkProblem(flowId: string, guides: Pick<GuideSummary, 'id' | 'name' | 'stage'>[]): LinkProblem | undefined {
  if (!flowId) return { short: 'No guide chosen', text: 'Choose a guide. This one cannot be published without it.' };
  const guide = guides.find(({ id }) => id === flowId);
  if (!guide) return { short: 'Guide was deleted', text: 'This guide was deleted. Choose another one.' };
  switch (guide.stage) {
    case 'draft':
      return { short: 'Guide not published', text: `“${guide.name}” is not published yet. Publish it first.` };
    case 'archived':
      return { short: 'Guide is archived', text: `“${guide.name}” is archived. Choose another one.` };
    case 'paused':
      return { short: 'Guide is paused', text: `“${guide.name}” is paused. People do not see this until you resume it.`, allowed: true };
    case 'published':
      return undefined;
  }
}
