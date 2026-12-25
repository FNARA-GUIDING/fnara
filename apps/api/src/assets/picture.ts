import { MAX_SVG_BYTES } from '@fnara/contracts/schemas';
import type { PictureType } from '@fnara/contracts';
import sharp, { type Sharp } from 'sharp';
import { readSvg } from './svg.js';

export interface CheckedPicture {
  type: PictureType;
  extension: string;
  data: Buffer;
  width: number | null;
  height: number | null;
  /** Smaller WebP copies, narrowest first. */
  variants: { width: number; data: Buffer }[];
}

/** The message is for the person who uploaded the file. */
export class PictureRefused extends Error {}

const MAX_PIXELS = 50_000_000;
/** WebP can hold no more. */
const MAX_SIDE = 16_383;
const MAX_WIDTH = 2560;
const VARIANT_WIDTHS = [320, 640, 1280];

const NOT_A_PICTURE = 'This file is not a picture that we can read. Use a PNG, JPEG, GIF, WebP, AVIF or SVG.';

// The image library reads more than we accept. Only these parsers may see a file.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({
  operation: ['VipsForeignLoadPng', 'VipsForeignLoadJpeg', 'VipsForeignLoadNsgif', 'VipsForeignLoadWebp', 'VipsForeignLoadHeif'],
});

/** Reads what the file really is. A name or a type that came with it plays no part. */
export async function checkPicture(file: Buffer): Promise<CheckedPicture> {
  if (file.length === 0) throw new PictureRefused('This file is empty.');
  if (/^(?:\xef\xbb\xbf)?\s*</.test(file.toString('latin1', 0, 1000))) return checkSvg(file);

  const meta = await sharp(file, { limitInputPixels: false }).metadata().catch(refuse(NOT_A_PICTURE));
  const { width, height } = meta.autoOrient;
  if (width * height > MAX_PIXELS || Math.max(width, height) > MAX_SIDE) {
    throw new PictureRefused(`This picture has too many pixels. Use one of at most 50 megapixels, and ${MAX_SIDE} pixels wide or high.`);
  }

  if ((meta.pages ?? 1) > 1) {
    if (meta.format !== 'gif' && meta.format !== 'webp') throw new PictureRefused(NOT_A_PICTURE);
    // Making an animation again takes minutes, so it stays as it is.
    await decode(open(file).stats());
    return { type: `image/${meta.format}`, extension: meta.format, data: file, width, height, variants: [] };
  }

  // A new file: it leaves out where a photo was taken, and anything else that was hidden in the old one.
  const main = resized(file, MAX_WIDTH);
  const [type, extension, encoded] = ((): [PictureType, string, Sharp] => {
    if (meta.format === 'jpeg') return ['image/jpeg', 'jpg', main.jpeg({ quality: 90 })];
    if (meta.format === 'png' || meta.format === 'gif') return ['image/png', 'png', main.png()];
    return ['image/webp', 'webp', main.webp({ quality: 90 })];
  })();
  const { data, info } = await decode(encoded.toBuffer({ resolveWithObject: true }));
  const variants = [];
  for (const target of VARIANT_WIDTHS.filter((w) => w < info.width)) {
    variants.push({ width: target, data: await decode(resized(file, target).webp({ quality: 82 }).toBuffer()) });
  }
  return { type, extension, data, width: info.width, height: info.height, variants };
}

function checkSvg(file: Buffer): CheckedPicture {
  if (file.length > MAX_SVG_BYTES) throw new PictureRefused(`Use an SVG of at most ${MAX_SVG_BYTES / 1024 / 1024} MB.`);
  const size = readSvg(file);
  if (!size) throw new PictureRefused('This SVG is damaged, or holds a script or something else that is not a picture. Export it again without them, or use a PNG.');
  return { type: 'image/svg+xml', extension: 'svg', data: file, ...size, variants: [] };
}

const open = (file: Buffer) => sharp(file, { limitInputPixels: MAX_PIXELS, failOn: 'error' }).timeout({ seconds: 20 });
const resized = (file: Buffer, width: number) => open(file).autoOrient().resize({ width, withoutEnlargement: true });

const refuse = (message: string) => (cause: unknown) => {
  throw new PictureRefused(message, { cause });
};
const decode = <T>(work: Promise<T>) => work.catch(refuse('This picture is damaged or too complex. Save it again, or use another one.'));
