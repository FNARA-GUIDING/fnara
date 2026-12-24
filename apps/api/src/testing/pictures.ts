import sharp from 'sharp';

/** The start of a Windows program. */
export const EXE = Buffer.concat([Buffer.from('MZ\x90\0\x03\0\0\0\x04\0\0\0\xff\xff\0\0', 'latin1'), Buffer.alloc(2000, 7)]);
export const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12"><path d="M0 0h24v12H0z"/></svg>');
export const SCRIPT_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

export const plain = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#6847f5' } });

export async function animation(format: 'gif' | 'webp', frames = 3): Promise<Buffer> {
  const [width, height] = [400, 20];
  const pixels = Buffer.alloc(width * height * 3 * frames, 0).map((_, i) => Math.floor(i / (width * height * 3)) * 60);
  const image = sharp(pixels, { raw: { width, height: height * frames, channels: 3, pageHeight: height } });
  return image[format]({ loop: 0 }).toBuffer();
}
