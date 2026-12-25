/** What a survey reports and remembers. How it looks and works is tested in a browser, in `apps/demo/tests/survey.spec.ts`. */
import type { Release, SurveyFlow, SurveyQuestion } from '@fnara/contracts';
import fixture from '@fnara/contracts/fixtures/release.json';
import { ensureShadowRoot, OVERLAY_ROOT_ID } from '@fnara/ui-primitives';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FlowEventInput } from './events.js';
import { findElement, waitForElement } from './finder.js';
import type { Playing, PlayerContext } from './players.js';
import { playSurvey } from './survey.js';

const survey = (fixture as Release).flows.find((f): f is SurveyFlow => f.type === 'survey')!;
const text = (id: string, required = false): SurveyQuestion => ({ id, type: 'text', title: `Title ${id}`, required });

let events: FlowEventInput[];
let playing: Playing[];
const saveSteps = vi.fn();
const ended = vi.fn();

function play(questions: SurveyQuestion[] = survey.content.questions, more: Partial<PlayerContext> = {}): Playing | undefined {
  const result = playSurvey({ ...survey, content: { questions, thankYou: 'Thanks!' } }, {
    release: fixture as Release,
    root: () => ensureShadowRoot(OVERLAY_ROOT_ID),
    find: findElement,
    waitFor: waitForElement,
    emit: (event) => void events.push(event),
    startFlow: vi.fn(),
    asked: false,
    steps: [],
    saveSteps,
    opened: [],
    saveOpened: vi.fn(),
    doneItems: () => [],
    itemClicked: vi.fn(),
    loadPanel: vi.fn(),
    articleViewed: vi.fn(),
    ended,
    ...more,
  });
  if (result) playing.push(result);
  return result;
}

const root = () => document.getElementById(OVERLAY_ROOT_ID)?.shadowRoot;
const title = () => root()?.querySelector('dialog')?.getAttribute('aria-label');
const pick = (...values: string[]) => {
  for (const value of values) root()!.querySelector<HTMLInputElement>(`input[value="${value}"]`)!.click();
};
const send = () => root()!.querySelector<HTMLButtonElement>('[type=submit]')!.click();
const answers = () => events.flatMap((event) => (event.type === 'survey_answered' ? [[event.questionId, event.answer]] : []));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  events = [];
  playing = [];
  document.body.innerHTML = '<input id="site" />';
});
afterEach(() => {
  for (const guide of playing) guide.stop();
  vi.useRealTimers();
});

it('sends each answer as it is given, in the form the contract asks for', () => {
  play();
  pick('0');
  send();
  expect(answers()).toEqual([['nps', 0]]);
  pick('4');
  send();
  pick('results');
  send();
  pick('more-themes', 'more-languages');
  send();
  root()!.querySelector('textarea')!.value = '  Nice \n';
  send();
  expect(answers()).toEqual([['nps', 0], ['ease', 4], ['use', 'results'], ['missing', ['more-languages', 'more-themes']], ['comment', 'Nice']]);
  expect(events[0]).toEqual({ type: 'guide_shown' });
  expect(events.at(-1)).toEqual({ type: 'guide_completed' });
  expect(title()).toBe('Thanks!');
  expect(ended).not.toHaveBeenCalled();
  root()!.querySelector<HTMLButtonElement>('.close')!.click();
  expect(events.filter(({ type }) => type === 'guide_dismissed')).toEqual([]);
  expect(ended).toHaveBeenCalledOnce();
  expect(root()).toBeUndefined();
});

it('waits for a required answer, and goes over an empty one that is not', () => {
  play([text('a', true), text('b')]);
  root()!.querySelector('textarea')!.value = '   ';
  send();
  expect(title()).toBe('Title a');
  expect(root()!.querySelector('[role=alert]')!.textContent).toBe('Please answer this question.');
  root()!.querySelector('textarea')!.value = 'x';
  send();
  send();
  expect(answers()).toEqual([['a', 'x']]);
  expect(events.at(-1)).toEqual({ type: 'guide_completed' });
});

it('goes on after a page load at the same question, without counting as shown again', () => {
  play([text('a'), text('b'), text('c')]);
  expect(saveSteps).toHaveBeenLastCalledWith(['a'], true);
  send();
  expect(saveSteps).toHaveBeenLastCalledWith(['a', 'b'], true);
  playing.pop()!.stop();
  events = [];
  play([text('a'), text('b'), text('c')], { steps: ['a', 'b'] });
  expect(title()).toBe('Title b');
  expect(events).toEqual([]);
});

it('starts at the first question when the one from before was taken out', () => {
  play([text('a'), text('c')], { steps: ['b'] });
  expect(title()).toBe('Title a');
});

it('forgets its place when it is closed', () => {
  play();
  root()!.querySelector<HTMLButtonElement>('.close')!.click();
  expect(events.map(({ type }) => type)).toEqual(['guide_shown', 'guide_dismissed']);
  expect(saveSteps).toHaveBeenLastCalledWith([], false);
  expect(root()).toBeUndefined();
});

it('does not take the focus from someone who types', async () => {
  const field = document.querySelector<HTMLInputElement>('#site')!;
  field.focus();
  play();
  await vi.advanceTimersByTimeAsync(200);
  expect(document.activeElement).toBe(field);
  expect(root()!.querySelector('[role=status]')!.textContent).toBe('Question 1 of 5. How likely are you to recommend us?');
});

it('has one survey on the page. One that was asked for takes over', () => {
  expect(play()).toBeDefined();
  expect(play()).toBeUndefined();
  expect(play([text('a')], { asked: true })).toBeDefined();
  expect(root()!.querySelectorAll('dialog')).toHaveLength(1);
  expect(title()).toBe('Title a');
});

it('comes back when the site replaces the page, but does not fight for ever', async () => {
  play();
  document.body.innerHTML = '';
  await vi.advanceTimersByTimeAsync(400);
  expect(title()).toBe('How likely are you to recommend us?');
  for (let i = 0; i < 20; i++) {
    document.body.innerHTML = '';
    await vi.advanceTimersByTimeAsync(400);
  }
  expect(ended).toHaveBeenCalledOnce();
});
