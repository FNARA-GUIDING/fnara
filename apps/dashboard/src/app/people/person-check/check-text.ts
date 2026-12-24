import type { CheckResult, PersonCheck, PersonCheckItem } from '@fnara/contracts';
import { pageRuleText, personRuleText, valueText } from '../rule-text';
import { dateTime } from '../time';

export interface CheckLine {
  result: CheckResult;
  heading: string;
  /** What decided it. */
  text: string;
  rules: RuleLine[];
}

export interface RuleLine {
  /** Null: there was nothing to compare with. */
  passed: boolean | null;
  text: string;
  /** What the person has. */
  value?: string;
}

const guides = (count: number) => `${count} other ${count === 1 ? 'guide' : 'guides'}`;

/** The answer in one sentence. */
export function verdict({ result, guide }: Pick<PersonCheck, 'result' | 'guide'>, name: string): string {
  switch (result) {
    case 'passed':
      return `${name} would see “${guide.name}” now.`;
    case 'waiting':
      return `${name} may still see “${guide.name}”. Something has to happen first.`;
    case 'failed':
      return `${name} does not see “${guide.name}”.`;
  }
}

/** Every rule in words, in the order of the API: the first one that does not pass is the reason. `hasUrl`: a page was checked. */
export function checkLines(check: PersonCheck, hasUrl: boolean): CheckLine[] {
  return check.checks.map((item) => ({ result: item.result, rules: rulesOf(item, hasUrl), ...words(item, check, hasUrl) }));
}

function words(item: PersonCheckItem, { first, lastEventAt }: PersonCheck, hasUrl: boolean): { heading: string; text: string } {
  switch (item.type) {
    case 'live':
      return { heading: 'Live on your site', text: liveText(item) };
    case 'end':
      return { heading: 'End date', text: `${item.result === 'failed' ? 'It ended on' : 'It ends on'} ${dateTime(item.at)}.` };
    case 'start':
      return { heading: 'Start date', text: `${item.result === 'waiting' ? 'It starts on' : 'It started on'} ${dateTime(item.at)}.` };
    case 'person':
      return { heading: 'Audience', text: audienceText(item) };
    case 'repeat':
      return { heading: 'Seen before', text: repeatText(item) };
    case 'page':
      if (!item.rules.length) return { heading: 'Page', text: 'It can show on every page.' };
      if (!hasUrl) return { heading: 'Page', text: 'It only shows on some pages. Write the address of a page above to check it.' };
      return { heading: 'Page', text: item.result === 'passed' ? 'This page fits.' : 'It does not show on this page.' };
    case 'max_per_day': {
      const text = item.shown ? `${guides(item.shown)} ${item.shown === 1 ? 'counts' : 'count'} in the last 24 hours.` : 'No other guide in the last 24 hours.';
      return { heading: 'Guides per day', text: item.result === 'waiting' ? `The limit is reached. ${text}${comesFirst(first)}` : text };
    }
    case 'hours_between': {
      const text = item.lastAt === undefined ? 'They have not seen another guide.' : `The last other guide was ${dateTime(item.lastAt)}.`;
      return { heading: 'Time between guides', text: item.result === 'waiting' ? `It is too soon after another guide. ${first.length ? comesFirst(first).trim() : text}` : text };
    }
    case 'trigger':
      return { heading: 'What starts it', text: triggerText(item, lastEventAt) };
  }
}

const comesFirst = (first: PersonCheck['first']): string => (first.length ? ` These come first: ${first.map(({ name }) => `“${name}”`).join(', ')}.` : '');

type Item<T extends PersonCheckItem['type']> = Extract<PersonCheckItem, { type: T }>;

function liveText({ result, stage }: Item<'live'>): string {
  if (result === 'waiting') return 'It is published and on its way to your site. That takes about a minute.';
  if (result === 'passed') return stage === 'published' ? 'Your site has it.' : 'Your site still has it, for about a minute.';
  if (stage === 'paused') return 'It is paused.';
  return stage === 'archived' ? 'It is archived.' : 'It is a draft. Publish it first. The rules below are those of the draft.';
}

function audienceText({ rules, result }: Item<'person'>): string {
  if (!rules.length) return 'It is for everyone.';
  if (result === 'failed') return rules.some(({ passed }) => passed) ? 'They have to match all of these rules.' : 'They do not match these rules.';
  return rules.every(({ passed }) => passed) ? 'They match.' : 'They match. One of these rules is enough.';
}

function repeatText({ result, history }: Item<'repeat'>): string {
  if (!history) return 'They have not seen it yet.';
  const when = dateTime(history.endedAt ?? history.shownAt);
  if (result === 'failed') return history.state === 'completed' ? `They completed it on ${when}, so it does not come back.` : `They closed it on ${when}, and it shows only once.`;
  if (result === 'waiting') return `They closed it on ${when}, in this visit. It can come back on the next one.`;
  return history.state === 'started' ? 'They started it and did not finish, so it goes on.' : `They saw it before, on ${dateTime(history.shownAt)}, and it can come back.`;
}

function triggerText({ trigger }: Item<'trigger'>, lastEventAt: string | null): string {
  switch (trigger.type) {
    case 'page_load':
      return 'It starts by itself when the page opens.';
    case 'manual':
      return 'It does not start by itself, only from another guide, a link or your code.';
    case 'event':
      return `It waits until your site sends “${trigger.name}”. ${lastEventAt ? `For this user that last happened on ${dateTime(lastEventAt)}.` : 'That has not happened for this user.'}`;
    case 'click':
      return 'It waits until they click an element on the page.';
    case 'element':
      return 'It waits until an element appears on the page.';
  }
}

function rulesOf(item: PersonCheckItem, hasUrl: boolean): RuleLine[] {
  if (item.type === 'person') return item.rules.map(({ rule, passed, value }) => ({ passed, text: personRuleText(rule), value: valueText(value) }));
  if (item.type !== 'page') return [];
  return item.rules.map(({ rule, passed }, index) => ({
    passed: hasUrl ? passed : null,
    text: index ? `${rule.join} ${lowerFirst(pageRuleText(rule))}` : pageRuleText(rule),
  }));
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
