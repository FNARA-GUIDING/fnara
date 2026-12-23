import type { Release } from '@fnara/contracts';
import { describe, expect, it } from 'vitest';
import { cases, summary } from './cases.js';
import { decideFlows } from './decide.js';

const find = (name: string) => cases.find((c) => c.name === name)!;

describe('decideFlows', () => {
  it('has a different name for every case', () => {
    expect(new Set(cases.map((c) => c.name)).size).toBe(cases.length);
  });

  it.each(cases)('$name', ({ release, situation, expected }) => {
    const before = JSON.stringify({ release, situation });
    expect(summary(decideFlows(release, situation))).toEqual(expected);
    expect(JSON.stringify({ release, situation })).toBe(before);
  });

  it('says for each rule what decided it', () => {
    const { release, situation } = find('all rules for {"plan":"pro"}');
    const limited: Release = { ...release, frequency: { maxPerDay: 2, hoursBetween: 1 } };
    const [plan, admin] = release.flows[0]!.targeting.people.rules;
    const history = { x: { state: 'completed' as const, shownAt: situation.now - 1000 } };
    const [decision] = decideFlows(limited, { ...situation, history });
    const person = {
      type: 'person',
      result: 'failed',
      rules: [
        { rule: plan, passed: true, value: 'pro' },
        { rule: admin, passed: false, value: null },
      ],
    };
    expect(decision!.reason).toEqual(person);
    expect(decision!.checks).toEqual([
      person,
      { type: 'repeat', result: 'passed' },
      { type: 'page', result: 'passed', rules: [] },
      { type: 'max_per_day', result: 'passed', shown: 1 },
      { type: 'hours_between', result: 'waiting', lastAt: situation.now - 1000 },
      { type: 'trigger', result: 'passed', trigger: { type: 'page_load' } },
    ]);
  });

  it('decides only about the flows asked for, with the limits of all', () => {
    const { release, situation } = find('hours between guides');
    const [, b] = release.flows;
    expect(summary(decideFlows(release, situation, [b!]))).toEqual(['b: show']);
    const history = { a: { state: 'started' as const, shownAt: situation.now } };
    expect(summary(decideFlows(release, { ...situation, history }, [b!]))).toEqual(['b: hours_between waiting']);
  });
});
