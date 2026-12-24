import sharp from 'sharp';
import { animation, EXE, plain, SCRIPT_SVG, SVG } from '../testing/pictures.js';
import { checkPicture, PictureRefused } from './picture.js';

const refused = (file: Buffer, message: RegExp) =>
  expect(checkPicture(file)).rejects.toSatisfy((error) => error instanceof PictureRefused && message.test(error.message));

describe('checkPicture', () => {
  it('refuses a program, a text, a page and an empty file', async () => {
    await refused(EXE, /not a picture/);
    await refused(Buffer.from('hello'), /not a picture/);
    await refused(Buffer.alloc(0), /empty/);
    await refused(Buffer.from('<!doctype html><script>alert(1)</script>'), /SVG/);
  });

  it('refuses a real picture of a kind that we do not take', async () => {
    await refused(await plain(10, 10).tiff().toBuffer(), /not a picture/);
    // The image library would read this one, and skip our check of the SVG.
    await refused(Buffer.concat([Buffer.alloc(1100, ' '), SCRIPT_SVG]), /not a picture/);
    await refused(Buffer.from(`\ufeff${SCRIPT_SVG.toString()}`, 'utf16le'), /not a picture/);
  });

  it('refuses half a picture', async () => {
    const noise = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#000', noise: { type: 'gaussian', mean: 128, sigma: 30 } } }).png().toBuffer();
    await refused(noise.subarray(0, noise.length / 2), /damaged/);
  });

  it('refuses a small file with a huge picture in it', async () => {
    await refused(await plain(10_000, 5_001).png().toBuffer(), /too many pixels/);
    await refused(await plain(16_384, 10).png().toBuffer(), /too many pixels/);
  });

  it('makes smaller copies, never larger ones', async () => {
    const large = await checkPicture(await plain(4000, 3000).jpeg().toBuffer());
    expect(large).toMatchObject({ type: 'image/jpeg', extension: 'jpg', width: 2560, height: 1920 });
    expect(large.variants.map((v) => v.width)).toEqual([320, 640, 1280]);
    for (const { width, data } of large.variants) expect(await sharp(data).metadata()).toMatchObject({ format: 'webp', width, height: width * 0.75 });

    const small = await checkPicture(await plain(320, 200).png().toBuffer());
    expect(small).toMatchObject({ type: 'image/png', width: 320, height: 200, variants: [] });
  });

  it.each([
    ['webp', 'image/webp'],
    ['avif', 'image/webp'],
    ['gif', 'image/png'],
  ] as const)('reads %s', async (format, type) => {
    const picture = await checkPicture(await plain(40, 30)[format]().toBuffer());
    expect(picture).toMatchObject({ type, width: 40, height: 30 });
    expect(`image/${(await sharp(picture.data).metadata()).format}`).toBe(type);
  });

  it('turns a photo upright and removes what the camera wrote in it', async () => {
    const photo = await plain(60, 40).withExif({ IFD0: { Copyright: 'secret-place' } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    expect(photo.includes('secret-place') || (await sharp(photo).metadata()).exif).toBeTruthy();
    const picture = await checkPicture(photo);
    expect(picture).toMatchObject({ width: 40, height: 60 });
    expect((await sharp(picture.data).metadata()).exif).toBeUndefined();
  });

  it.each(['gif', 'webp'] as const)('keeps an animated %s as it is', async (format) => {
    const file = await animation(format);
    const picture = await checkPicture(file);
    expect(picture).toMatchObject({ type: `image/${format}`, extension: format, width: 400, height: 20, variants: [] });
    expect(picture.data).toBe(file);
  });

  it('keeps a harmless SVG as it is', async () => {
    expect(await checkPicture(SVG)).toEqual({ type: 'image/svg+xml', extension: 'svg', data: SVG, width: 24, height: 12, variants: [] });
    await refused(SCRIPT_SVG, /script/);
    await refused(Buffer.concat([SVG, Buffer.alloc(2 * 1024 * 1024, ' ')]), /at most 2 MB/);
  });
});
