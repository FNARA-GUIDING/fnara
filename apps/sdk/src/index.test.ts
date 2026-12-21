import { describe, expect, it } from 'vitest';
import { identify, getState } from './index.js';

describe('sdk', () => {
  it('stores the identity', () => {
    identify({ userId: 'u1' });
    expect(getState().identity?.userId).toBe('u1');
  });
});
