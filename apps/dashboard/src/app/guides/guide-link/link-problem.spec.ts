import type { GuideStage } from '@fnara/contracts';
import { linkProblem } from './link-problem';

const guides = (['draft', 'published', 'paused', 'archived'] as GuideStage[]).map((stage) => ({ id: stage, name: 'Tour', stage }));

it('says why a linked guide cannot start', () => {
  expect(linkProblem('published', guides)).toBeUndefined();
  expect(linkProblem('', guides)?.short).toBe('No guide chosen');
  expect(linkProblem('gone', guides)?.short).toBe('Guide was deleted');
  expect(linkProblem('draft', guides)).toEqual({ short: 'Guide not published', text: '“Tour” is not published yet. Publish it first.' });
  expect(linkProblem('archived', guides)?.short).toBe('Guide is archived');
  // The only one that can be published.
  expect(guides.filter(({ id }) => linkProblem(id, guides)?.allowed).map(({ id }) => id)).toEqual(['paused']);
});
