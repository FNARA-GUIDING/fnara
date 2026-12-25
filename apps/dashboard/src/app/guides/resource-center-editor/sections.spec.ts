import type { ResourceSection } from '@fnara/contracts';
import { resourceSectionSchema } from '@fnara/contracts/schemas';
import { SECTION_KINDS, type SectionOf, copySection, newSection, sectionProblem } from './sections';

const isFinished = (section: ResourceSection) => resourceSectionSchema.safeParse(section).success;
const guides = [
  { id: 'live', name: 'Tour', stage: 'published' as const },
  { id: 'paused', name: 'Paused', stage: 'paused' as const },
  { id: 'draft', name: 'Draft', stage: 'draft' as const },
];
const guideItems = (...flowIds: string[]) => ({ ...newSection('flows'), items: flowIds.map((flowId, i) => ({ id: `i${i}`, flowId, title: 'Go' })) }) as ResourceSection;

it('makes every type, and says what is missing exactly when it could not be published', () => {
  const wanted = ['No guide chosen', 'No guide chosen', undefined, undefined, 'A link is not finished', 'No way to reach you yet'];
  SECTION_KINDS.forEach(({ make }, i) => {
    const section = make();
    expect(sectionProblem(section)).toBe(wanted[i]);
    expect(isFinished(section)).toBe(wanted[i] === undefined);
    expect(sectionProblem({ ...section, title: ' ' })).toBe('Title is empty');
  });
  const contact = newSection('contact') as SectionOf<'contact'>;
  expect(sectionProblem({ ...contact, buttonLabel: '' })).toBe('Button has no text');
  const done = { ...contact, action: { type: 'email' as const, address: 'help@tidemark.example' } };
  expect(sectionProblem(done)).toBeUndefined();
  expect(isFinished(done)).toBe(true);
  expect(sectionProblem({ ...newSection('links'), items: [] } as ResourceSection)).toBe('Needs a link');
});

it('says when a linked guide cannot start, the worst first', () => {
  expect(sectionProblem(guideItems('live'), guides)).toBeUndefined();
  expect(sectionProblem(guideItems('live', 'paused'), guides)).toBe('Guide is paused');
  expect(sectionProblem(guideItems('paused', 'draft'), guides)).toBe('Guide not published');
  // The list of guides is not there yet.
  expect(sectionProblem(guideItems('draft'))).toBeUndefined();
});

it('copies a section with new ids for its items too', () => {
  const section = guideItems('live', 'paused') as SectionOf<'flows'>;
  const copy = copySection(section) as SectionOf<'flows'>;
  expect(new Set([section, copy].flatMap(({ id, items }) => [id, ...items.map((item) => item.id)])).size).toBe(6);
  expect(copy.items.map(({ flowId }) => flowId)).toEqual(['live', 'paused']);
});
