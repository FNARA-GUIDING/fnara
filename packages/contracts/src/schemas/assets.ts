import { z } from 'zod';

/** The `uploads` bucket has the same limit. */
export const MAX_PICTURE_BYTES = 20 * 1024 * 1024;
/** An SVG has a lower limit of its own, which the API checks once the file has arrived. */
export const MAX_SVG_BYTES = 2 * 1024 * 1024;

export const pictureTypeSchema = z.enum(
  ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/svg+xml'],
  'Use a PNG, JPEG, GIF, WebP, AVIF or SVG picture',
);

export const newPictureSchema = z.strictObject({
  type: pictureTypeSchema,
  size: z.number().int().min(1, 'This file is empty').max(MAX_PICTURE_BYTES, 'Use a picture of at most 20 MB'),
});
