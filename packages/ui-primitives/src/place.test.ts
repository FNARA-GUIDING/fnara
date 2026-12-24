import { describe, expect, it } from 'vitest';
import { center, place } from './place.js';

const view = { left: 0, top: 0, width: 1000, height: 800 };
const box = { width: 300, height: 200 };
const at = (left: number, top: number, width = 100, height = 40) => ({ left, top, width, height });

describe('place', () => {
  it.each([
    ['bottom', { left: 400, top: 460 }],
    ['top', { left: 400, top: 180 }],
    ['left', { left: 180, top: 320 }],
    ['right', { left: 620, top: 320 }],
  ] as const)('goes to the %s when there is room', (side, spot) => {
    expect(place(at(500, 400), box, view, side)).toEqual({ side, ...spot, ...box });
  });

  it.each([
    ['top', at(500, 0), 'bottom'],
    ['bottom', at(500, 760), 'top'],
    ['left', at(0, 400), 'right'],
    ['right', at(900, 400), 'left'],
    ['auto', at(500, 400), 'bottom'],
    ['auto', at(500, 700), 'right'],
    ['auto', at(900, 700), 'top'],
  ] as const)('%s near an edge flips to where there is room', (wanted, element, side) => {
    expect(place(element, box, view, wanted).side).toBe(side);
  });

  it('shifts to stay in the window', () => {
    expect(place(at(0, 400), box, view, 'bottom').left).toBe(12);
    expect(place(at(900, 400), box, view, 'bottom').left).toBe(688);
    expect(place(at(500, 780), box, view, 'right').top).toBe(588);
    // The element was scrolled away.
    expect(place(at(500, -900), box, view, 'bottom').top).toBe(12);
  });

  it('gets less high when no side has room, but stays high enough to read', () => {
    const phone = { left: 0, top: 0, width: 390, height: 700 };
    const placed = place(at(100, 300), { width: 366, height: 600 }, phone);
    expect(placed).toMatchObject({ side: 'bottom', top: 360, height: 328 });
    expect(place(at(0, 0, 390, 700), { width: 366, height: 600 }, phone).height).toBe(160);
  });

  it('uses the part of the window that can be seen', () => {
    const visible = { left: 50, top: 100, width: 390, height: 300 };
    expect(place(at(60, 120), { width: 300, height: 100 }, visible, 'top')).toMatchObject({ side: 'bottom', left: 62, top: 180 });
  });
});

it('center keeps a box that is too high inside', () => {
  expect(center(box, view)).toEqual({ left: 350, top: 300, ...box });
  expect(center({ width: 300, height: 2000 }, view)).toEqual({ left: 350, top: 12, width: 300, height: 776 });
});
