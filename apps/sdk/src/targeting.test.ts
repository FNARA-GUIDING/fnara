import { cases } from '@fnara/targeting/cases';
import { expect, it } from 'vitest';
import { chooseFlows } from './targeting.js';

// The API runs the same cases, so the person check and the browser agree.
it.each(cases)('$name', ({ release, situation, expected }) => {
  const shown = expected.filter((line) => line.endsWith(': show')).map((line) => line.replace(': show', ''));
  expect(chooseFlows(release, situation).map((flow) => flow.id)).toEqual(shown);
});
