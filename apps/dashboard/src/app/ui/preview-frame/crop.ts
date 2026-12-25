/** The part of the frame's page that is shown: most of a page around a short card is empty. */
export interface Crop {
  top: number;
  height: number;
}

/** The least that is shown, and the steps it grows by, so that typing does not move the box at each key. */
export const CROP_LEAST = 240;
export const CROP_STEP = 80;
/** Kept free above and below what is drawn, for its shadow and arrow. */
const AROUND = 24;

/** The part that holds everything from `from` to `to`, in the middle of it where the page has room. */
export function cropAround(from: number, to: number, page: number): Crop {
  const needed = Math.ceil((to - from + 2 * AROUND) / CROP_STEP) * CROP_STEP;
  const height = Math.min(page, Math.max(CROP_LEAST, needed));
  const top = Math.max(0, Math.min(page - height, Math.round((from + to - height) / 2)));
  return { top, height };
}
