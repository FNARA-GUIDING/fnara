import { SaxesParser } from 'saxes';

const SVG = 'http://www.w3.org/2000/svg';
const XHTML = 'http://www.w3.org/1999/xhtml';
const SAFE_LINK = /^(?:$|#|https?:|data:image\/(?:png|jpe?g|gif|webp|avif)[;,])/i;

export interface SvgSize {
  width: number | null;
  height: number | null;
}

/** Undefined when this is not an SVG, or when a browser that opens it could run a script. */
export function readSvg(file: Buffer): SvgSize | undefined {
  let size: SvgSize | undefined;
  const refuse = (why: string) => {
    throw new Error(why);
  };

  const parser = new SaxesParser({ xmlns: true });
  parser.on('error', (error) => refuse(error.message));
  // Another encoding would make a browser read another text than this one.
  parser.on('xmldecl', ({ encoding = 'utf-8' }) => void (/^(?:utf-8|us-ascii)$/i.test(encoding) || refuse('encoding')));
  // A style sheet for XML can write a script into the page.
  parser.on('processinginstruction', () => refuse('processing instruction'));
  // Entities can hide what a browser will see.
  parser.on('doctype', (doctype) => void (doctype.includes('[') && refuse('entities')));
  parser.on('opentag', ({ uri, local, attributes }) => {
    if (!size) {
      if (uri !== SVG || local !== 'svg') refuse('not an SVG');
      size = sizeOf(attributes['width']?.value, attributes['height']?.value, attributes['viewBox']?.value);
    }
    if (uri === XHTML || (uri === SVG && ['script', 'foreignobject', 'handler'].includes(local.toLowerCase()))) refuse(local);
    for (const { local: name, value } of Object.values(attributes)) {
      if (/^on/i.test(name)) refuse(name);
      if (/^(?:href|src)$/i.test(name) && !SAFE_LINK.test(value.trim())) refuse(name);
      // An animation can change a link into a script.
      if (name === 'attributeName' && /^(?:.*:)?(?:href|on.*)$/i.test(value.trim())) refuse(name);
    }
  });

  try {
    parser.write(new TextDecoder('utf-8', { fatal: true }).decode(file)).close();
  } catch {
    return undefined;
  }
  return size;
}

function sizeOf(width = '', height = '', viewBox = ''): SvgSize {
  const pixels = (value: string | undefined) => (/^\d+(\.\d+)?(px)?$/.test(value ?? '') && Math.round(parseFloat(value!))) || null;
  const own = { width: pixels(width.trim()), height: pixels(height.trim()) };
  if (own.width && own.height) return own;
  const box = viewBox.trim().split(/[\s,]+/);
  return { width: pixels(box[2]), height: pixels(box[3]) };
}
