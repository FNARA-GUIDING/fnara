import { setupSteps } from './setup-steps';

const done = (given: Parameters<typeof setupSteps>[0]) => setupSteps(given).map((step) => step.done);

describe('setup steps', () => {
  it('are done one by one', () => {
    expect(done({ website: null, guides: [], heard: false })).toEqual([false, false, false, false]);
    expect(done({ website: 'https://a.example', guides: [{ stage: 'draft' }], heard: false })).toEqual([true, false, true, false]);
    expect(done({ website: 'https://a.example', guides: [{ stage: 'draft' }, { stage: 'paused' }], heard: true })).toEqual([true, true, true, true]);
  });
});
