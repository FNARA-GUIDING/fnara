import { expect, it } from 'vitest';
import { MAX_PICTURE_BYTES, newPictureSchema } from './index.js';

it('takes pictures of at most 20 MB, and nothing else', () => {
  const accepts = (type: string, size: number) => newPictureSchema.safeParse({ type, size }).success;
  expect(accepts('image/png', MAX_PICTURE_BYTES)).toBe(true);
  expect(accepts('image/png', MAX_PICTURE_BYTES + 1)).toBe(false);
  expect(accepts('image/png', 0)).toBe(false);
  expect(accepts('video/mp4', 1000)).toBe(false);
  expect(accepts('application/x-msdownload', 1000)).toBe(false);
});
