import { decideFlows } from '@fnara/targeting';
import { cases, summary } from '@fnara/targeting/cases';

// The SDK runs the same cases, so the person check and the browser agree.
describe('targeting in the API', () => {
  it.each(cases)('$name', ({ release, situation, expected }) => {
    expect(summary(decideFlows(release, situation))).toEqual(expected);
  });
});
