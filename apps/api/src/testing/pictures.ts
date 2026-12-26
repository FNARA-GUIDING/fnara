import { crc32 } from 'node:zlib';
import sharp from 'sharp';

/** The start of a Windows program. */
export const EXE = Buffer.concat([Buffer.from('MZ\x90\0\x03\0\0\0\x04\0\0\0\xff\xff\0\0', 'latin1'), Buffer.alloc(2000, 7)]);
export const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12"><path d="M0 0h24v12H0z"/></svg>');
export const SCRIPT_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

export const plain = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#6847f5' } });

/** A tiny PNG that says it is this large. Drawing a picture of that size takes seconds on a busy machine. */
export async function pngOfSize(width: number, height: number): Promise<Buffer> {
  const file = await plain(10, 10).png().toBuffer();
  // The first chunk of a PNG is its header, from byte 12: name, width, height, five settings, then the checksum of all that.
  file.writeUInt32BE(width, 16);
  file.writeUInt32BE(height, 20);
  file.writeUInt32BE(crc32(file.subarray(12, 29)), 29);
  return file;
}

export async function animation(format: 'gif' | 'webp', frames = 3): Promise<Buffer> {
  const [width, height] = [400, 20];
  const pixels = Buffer.alloc(width * height * 3 * frames, 0).map((_, i) => Math.floor(i / (width * height * 3)) * 60);
  const image = sharp(pixels, { raw: { width, height: height * frames, channels: 3, pageHeight: height } });
  return image[format]({ loop: 0 }).toBuffer();
}
