import type { GuideDraft, SurveyQuestion } from '@fnara/contracts';
import { STARTERS } from '../guides/starters.js';
import { isOutdated } from './attention.js';
import { toCsv } from './csv.js';
import { partsOf } from './parts.js';
import { knownQuestions } from './survey-replies.js';
import { resultOf } from './survey-results.js';

const tally = (value: unknown, people: number) => ({ questionId: 'q', value, isTotal: false, people });
const total = (people: number) => ({ questionId: 'q', value: null, isTotal: true, people });
const base = { id: 'q', title: 'Question', required: true };

describe('a cell of the file', () => {
  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1', '\n=1', '  =1+1', '＝1+1', '＋1', '－1', '＠a'])('cannot be a formula: %j', (value) => {
    expect(toCsv([value])).toBe(`"'${value}"\r\n`);
  });

  it('keeps other text as it is', () => {
    expect(toCsv(['a=b', '9', '', 'say "hi", please\nthanks', 'سلام'])).toBe('"a=b","9","","say ""hi"", please\nthanks","سلام"\r\n');
  });

  it('cannot leave its quotes to become a formula', () => {
    expect(toCsv(['x","=1+1'])).toBe('"x"",""=1+1"\r\n');
  });
});

describe('results of a question', () => {
  it('give the NPS score, from 9 and 10 minus 0 to 6', () => {
    const result = resultOf({ ...base, type: 'nps' }, 'Question', [tally(10, 4), tally(9, 1), tally(8, 1), tally(7, 1), tally(6, 2), tally(0, 1), total(10)]);
    expect(result).toEqual({ id: 'q', name: 'Question', type: 'nps', people: 10, score: 20, promoters: 5, passives: 2, detractors: 3, counts: [1, 0, 0, 0, 0, 0, 2, 1, 1, 1, 4] });
  });

  it('leave out answers that the question does not have', () => {
    expect(resultOf({ ...base, type: 'rating', points: 3 }, 'Question', [tally(3, 1), tally(2, 2), tally(9, 5), tally('3', 7), total(15)])).toMatchObject({ people: 3, average: 2.3, counts: [0, 2, 1] });
  });

  it('say nothing without answers', () => {
    expect(resultOf({ ...base, type: 'nps' }, 'Question', [])).toMatchObject({ people: 0, score: null });
    expect(resultOf({ ...base, type: 'rating', points: 5 }, 'Question', [])).toMatchObject({ people: 0, average: null });
  });
});

it('old replies keep the questions and options that were taken out of the survey, with their latest words', () => {
  const question = (id: string, title: string, options: [string, string][]): SurveyQuestion => ({ ...base, id, title, type: 'single_choice', options: options.map(([id, label]) => ({ id, label })) });
  const live = [question('b', 'New words', [['yes', 'Yes!']]), question('c', ' ', [])];
  const older = [question('a', 'Gone', []), question('b', 'Old words', [['yes', 'Yes'], ['no', 'No']])];
  expect(knownQuestions([live, older]).map(({ id, title, options }) => [id, title, [...options]])).toEqual([
    ['b', 'New words', [['yes', 'Yes!'], ['no', 'No']]],
    ['c', 'Question 2', []],
    ['a', 'Gone', []],
  ]);
});

it('a translation is outdated only when its own text changed', () => {
  const draft = STARTERS.tour as GuideDraft;
  const key = 'flows.a.content.steps.welcome.blocks.title.text';
  const outdated = (texts: Parameters<typeof isOutdated>[2]) => isOutdated('a', draft, texts);
  expect(outdated({ [key]: { text: 'Bienvenue', source: 'Welcome' } })).toBe(false);
  expect(outdated({ [key]: { text: 'Bienvenue', source: 'Hello' } })).toBe(true);
  expect(outdated({ [key]: { text: ' ', source: 'Hello' }, 'flows.a.content.steps.gone.blocks.title.text': { text: 'Fini', source: 'Done' } })).toBe(false);
});

it('parts are named by their heading, their first text, or their place', () => {
  const draft = structuredClone(STARTERS.tour);
  const [step] = draft.content.steps;
  draft.content.steps = [step!, { ...step!, id: 'b', blocks: [{ type: 'text', id: 't', text: 'Only text' }] }, { ...step!, id: 'c', blocks: [] }];
  expect(partsOf('tour', draft as GuideDraft)).toEqual([{ id: 'welcome', name: 'Welcome' }, { id: 'b', name: 'Only text' }, { id: 'c', name: 'Step 3' }]);
});
