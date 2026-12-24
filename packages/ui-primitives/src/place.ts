import type { Side } from '@fnara/contracts';

/** In pixels, from the top left of the window. */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Placed extends Rect {
  /** The side of the element it ended up on. */
  side: Side;
}

/** Between the element and the box, with room for an arrow. */
const GAP = 20;
/** Between the box and the edge of the window. */
const MARGIN = 12;
/** A box that has to shrink stays high enough to read and scroll. */
const MIN_HEIGHT = 160;
const SIDES: Side[] = ['bottom', 'right', 'top', 'left'];
const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

const isBeside = (side: Side) => side === 'left' || side === 'right';
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

/** The box in the middle of the window, made less high when it does not fit. */
export function center(box: { width: number; height: number }, view: Rect): Rect {
  const height = Math.min(box.height, view.height - 2 * MARGIN);
  return { left: view.left + (view.width - box.width) / 2, top: view.top + (view.height - height) / 2, width: box.width, height };
}

/**
 * Puts a box next to an element. Without room on the wanted side it goes to the opposite one, then to any other.
 * It always stays inside the window: near an edge it shifts, and when no side has room it gets less high.
 */
export function place(element: Rect, box: { width: number; height: number }, view: Rect, wanted: Side | 'auto' = 'auto'): Placed {
  const viewRight = view.left + view.width;
  const viewBottom = view.top + view.height;
  const right = element.left + element.width;
  const bottom = element.top + element.height;
  const room = { top: element.top - view.top, bottom: viewBottom - bottom, left: element.left - view.left, right: viewRight - right };
  const fits = (side: Side) => room[side] >= GAP + MARGIN + (isBeside(side) ? box.width : box.height);
  const order = wanted === 'auto' ? SIDES : [wanted, OPPOSITE[wanted], ...SIDES];
  const side = order.find(fits) ?? (room.top > room.bottom ? 'top' : 'bottom');

  const { width } = box;
  const most = view.height - 2 * MARGIN;
  const height = Math.min(box.height, most, isBeside(side) ? most : Math.max(MIN_HEIGHT, room[side] - GAP - MARGIN));
  const left = { left: element.left - width - GAP, right: right + GAP }[side as 'left' | 'right'] ?? element.left + (element.width - width) / 2;
  const top = { top: element.top - height - GAP, bottom: bottom + GAP }[side as 'top' | 'bottom'] ?? element.top + (element.height - height) / 2;
  return {
    side,
    left: clamp(left, view.left + MARGIN, viewRight - width - MARGIN),
    top: clamp(top, view.top + MARGIN, viewBottom - height - MARGIN),
    width,
    height,
  };
}
