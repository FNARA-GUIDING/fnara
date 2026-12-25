import type { FlowType, PageRule, Targeting, Trigger } from '@fnara/contracts';
import { pageRuleText, personRuleText } from '../../people/rule-text';
import { dateTime } from '../../people/time';
import { targetName } from '../../ui/element-input/target-name';
import { zoneText } from './local-time';
import { pageGroups } from './contradictions';

/** The resource center is a button that is always there: nothing starts it. */
export const hasTrigger = (type: FlowType): boolean => type !== 'resource_center';

/** Only then do delay, repeat and priority mean something: a guide that is started by hand does not ask for them. */
export const startsByItself = (trigger: Trigger): boolean => trigger.type !== 'manual';

/** Stands for what is still to be written. */
const UNFINISHED = '…';

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

function pagesText(rules: PageRule[]): string {
  if (!rules.length) return 'on every page';
  const groups = pageGroups(rules).map((group) => group.map((rule) => lowerFirst(pageRuleText({ ...rule, value: rule.value.trim() || UNFINISHED }))).join(' and '));
  return `on pages where the ${groups.map((group, index) => (groups.length > 1 && pageGroups(rules)[index]!.length > 1 ? `(${group})` : group)).join(' or ')}`;
}

function triggerText(trigger: Trigger): string {
  switch (trigger.type) {
    case 'page_load':
      return 'It starts when the page opens';
    case 'manual':
      return 'It does not start by itself, only from another guide, a link or your code';
    case 'event':
      return `It starts when your site sends “${trigger.name.trim() || UNFINISHED}”`;
    case 'click':
      return `It starts when they click ${targetName(trigger.element) ?? 'an element that you still have to choose'}`;
    case 'element':
      return `It starts when ${targetName(trigger.element) ?? 'an element that you still have to choose'} appears on the page`;
  }
}

const REPEATS: Record<Targeting['repeat'], string> = {
  once: 'It does not come back after they finish or close it.',
  until: 'It comes back on later visits until they finish it.',
  always: 'It comes back every time, also after they finish it.',
};

/** All the rules in plain words, one sentence each. */
export function summary(type: FlowType, { pages, people, trigger, repeat, delaySeconds, startsAt, endsAt }: Targeting): string[] {
  const who = people.rules.length ? `Users whose ${people.rules.map((rule) => personRuleText({ ...rule, trait: rule.trait.trim() || UNFINISHED })).join(people.match === 'all' ? ' and ' : ' or ')}` : 'Everyone';
  const sentences = [`${who} can see it ${pagesText(pages)}.`];
  if (hasTrigger(type)) {
    const delay = delaySeconds && startsByItself(trigger) ? `, after ${delaySeconds} ${delaySeconds === 1 ? 'second' : 'seconds'}` : '';
    sentences.push(`${triggerText(trigger)}${delay}.`);
    if (startsByItself(trigger)) sentences.push(REPEATS[repeat]);
  }
  if (startsAt || endsAt) {
    const range = [startsAt && `from ${dateTime(startsAt)}`, endsAt && `until ${dateTime(endsAt)}`].filter(Boolean).join(' ');
    sentences.push(`It is live ${range} (${zoneText(startsAt ?? endsAt)}).`);
  }
  return sentences;
}
