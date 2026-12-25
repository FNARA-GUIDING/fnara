import { cropAround } from './crop';

describe('cropAround', () => {
  it('shows no less than the least, around the middle of what is drawn', () => {
    expect(cropAround(170, 280, 448)).toEqual({ top: 105, height: 240 });
  });

  it('grows in steps, and not beyond the page', () => {
    expect(cropAround(100, 300, 448).height).toBe(320);
    expect(cropAround(100, 340, 448).height).toBe(320);
    expect(cropAround(20, 420, 448)).toEqual({ top: 0, height: 448 });
  });

  it('stays inside the page', () => {
    expect(cropAround(24, 180, 448).top).toBe(0);
    expect(cropAround(300, 424, 448)).toEqual({ top: 208, height: 240 });
  });

  it('is the whole page when that is lower than the least', () => {
    expect(cropAround(0, 10, 200)).toEqual({ top: 0, height: 200 });
  });
});
