import type { CheckResult } from '@fnara/contracts';
import { cases } from '@fnara/targeting/cases';
import { checkGuide, checkLive, visitStart } from './check-guide.js';

const NOW = Date.parse('2026-06-15T12:00:00Z');
const minutes = (n: number) => NOW - n * 60_000;
const find = (name: string) => cases.find((c) => c.name === name)!;

describe('checkGuide', () => {
  // The SDK runs the same cases (apps/sdk/src/rules.test.ts).
  it.each(cases)('agrees with the SDK: $name', ({ release, situation, expected }) => {
    for (const line of expected) {
      const [id, answer] = line.split(': ') as [string, string];
      const { result, checks } = checkGuide(release, id, situation);
      if (answer === 'show') {
        expect(result).toBe('passed');
        expect(checks.every((check) => check.result === 'passed')).toBe(true);
      } else {
        const [type, reason] = answer.split(' ') as [string, CheckResult];
        expect(result).toBe(reason);
        expect(checks.find((check) => check.result === reason)?.type).toBe(type);
      }
    }
  });

  it('names the guides that go first when the limit is the reason', () => {
    const { release, situation } = find('the limit goes to the highest priority');
    expect(checkGuide(release, 'a', situation).first).toEqual(['high']);
    expect(checkGuide(release, 'high', situation).first).toEqual([]);
    expect(checkGuide({ ...release, frequency: {} }, 'a', situation).first).toEqual([]);
  });

  it('lets the page rules wait when there is no address, also a rule about what it must not contain', () => {
    const { release, situation } = find('page: url_not_contains "embed=1" on https://app.example.com/home');
    expect(checkGuide(release, 'a', situation).result).toBe('passed');
    const { result, checks } = checkGuide(release, 'a', { ...situation, url: undefined });
    expect(result).toBe('waiting');
    expect(checks.find(({ type }) => type === 'page')).toMatchObject({ result: 'waiting', rules: [{ passed: false }] });
  });

  it('needs no address for a guide on every page', () => {
    const { release, situation } = find('hours between guides');
    expect(checkGuide(release, 'a', { ...situation, url: undefined }).result).toBe('passed');
  });
});

it('checkLive goes by the release that websites have', () => {
  expect(checkLive(true, 'paused').result).toBe('passed');
  expect(checkLive(false, 'published').result).toBe('waiting');
  for (const stage of ['draft', 'paused', 'archived'] as const) expect(checkLive(false, stage).result).toBe('failed');
});

it('visitStart goes back until half an hour without activity', () => {
  expect(visitStart([], NOW)).toBe(NOW);
  expect(visitStart([minutes(31), minutes(32)], NOW)).toBe(NOW);
  expect(visitStart([minutes(5), minutes(30), minutes(59), minutes(90)], NOW)).toBe(minutes(59));
});
