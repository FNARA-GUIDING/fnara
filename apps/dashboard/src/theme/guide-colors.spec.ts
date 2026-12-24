import { contrast, isHardToSee, textOn } from './guide-colors';

describe('the accent color of guides', () => {
  it('measures contrast like WCAG', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
    expect(contrast('#ffffff', '#767676')).toBeCloseTo(4.54, 2);
  });

  it('puts text on a button that can be read', () => {
    for (const color of ['#000000', '#ffffff', '#767676', '#777777', '#ffc62e', '#6847f5']) expect(contrast(color, textOn(color))).toBeGreaterThanOrEqual(4.5);
  });

  it('warns about colors that a white card swallows', () => {
    expect(isHardToSee('#ffc62e')).toBe(true);
    expect(isHardToSee('#6847f5')).toBe(false);
  });
});
