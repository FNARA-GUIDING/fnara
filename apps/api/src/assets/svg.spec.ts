import { readSvg } from './svg.js';

const NS = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"';
const svg = (inside: string, attributes = '') => `<svg ${NS} ${attributes}>${inside}</svg>`;
const read = (text: string) => readSvg(Buffer.from(text));

describe('readSvg', () => {
  it.each([
    ['a script', svg('<script>alert(1)</script>')],
    ['a script with a prefix', `<s:svg xmlns:s="http://www.w3.org/2000/svg"><s:script>alert(1)</s:script></s:svg>`],
    ['a script of a web page', svg('<h:script xmlns:h="http://www.w3.org/1999/xhtml">alert(1)</h:script>')],
    ['a web page inside', svg('<foreignObject><p xmlns="http://www.w3.org/1999/xhtml">x</p></foreignObject>')],
    ['an event handler', svg('', 'onload="alert(1)"')],
    ['an event handler deeper down', svg('<g><rect onclick="alert(1)"/></g>')],
    ['a script link', svg('<a xlink:href="javascript:alert(1)"><text>x</text></a>')],
    ['a script link, written with codes', svg('<a href="&#106;ava&#x9;script:alert(1)"><text>x</text></a>')],
    ['a script link after a space', svg('<a href=" javascript:alert(1)"/>')],
    ['a document in a link', svg('<use href="data:image/svg+xml;base64,PHN2Zy8+#x"/>')],
    ['an animation that makes a script link', svg('<a><animate attributeName="xlink:href" to="javascript:alert(1)"/></a>')],
    ['an animation that makes a handler', svg('<set attributeName="onclick" to="alert(1)"/>')],
    ['a style sheet that writes the page', `<?xml-stylesheet type="text/xsl" href="#x"?>${svg('')}`],
    ['entities', `<!DOCTYPE svg [<!ENTITY x "<script>alert(1)</script>">]>${svg('&x;')}`],
    ['another encoding', `<?xml version="1.0" encoding="utf-7"?>${svg('')}`],
    ['broken XML', `<svg ${NS}><g></svg>`],
    ['another document', '<html xmlns="http://www.w3.org/1999/xhtml"/>'],
    ['an SVG without its namespace', '<svg/>'],
    ['nothing', ''],
  ])('refuses %s', (_, text) => {
    expect(read(text)).toBeUndefined();
  });

  it('refuses bytes that are not UTF-8', () => {
    expect(readSvg(Buffer.from(svg('<text>\xe9</text>'), 'latin1'))).toBeUndefined();
  });

  it('refuses deep nesting, before it takes long', () => {
    const nested = (depth: number) => svg('<g>'.repeat(depth) + '</g>'.repeat(depth));
    const start = performance.now();
    expect(read(nested(50_000))).toBeUndefined();
    expect(performance.now() - start).toBeLessThan(1000);
    // Elements next to each other are not nested.
    expect(read(svg('<g><path/></g>'.repeat(1000)))).toBeDefined();
    expect(read(nested(99))).toBeDefined();
    expect(read(nested(100))).toBeUndefined();
  });

  it('does not take long for a long name in an animation', () => {
    const start = performance.now();
    expect(read(svg(`<set attributeName="${':on'.repeat(600_000)}&#10;x"/>`))).toBeUndefined();
    expect(read(svg(`<set attributeName="${':o'.repeat(900_000)}&#10;x"/>`))).toBeDefined();
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it('accepts what drawing programs write', () => {
    const text = `\ufeff<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<!-- Made by hand -->
${svg(
  `<i:namedview id="a"/><style>.a{fill:url(#g)}</style><defs><linearGradient id="g"/><linearGradient id="h" xlink:href="#g"/></defs>
  <image href="data:image/png;base64,AAAA"/><use xlink:href="#g"/><a href="https://example.com"><text>on &amp; off</text></a>
  <animate attributeName="opacity" from="0" to="1"/>`,
  'xmlns:i="http://www.inkscape.org/namespaces/inkscape" width="48px" height="32.4"',
)}`;
    expect(read(text)).toEqual({ width: 48, height: 32 });
  });

  it('reads the size, when there is one', () => {
    expect(read(svg('', 'width="100%" height="100%" viewBox="0 0 24 12"'))).toEqual({ width: 24, height: 12 });
    expect(read(svg('', 'width="2em"'))).toEqual({ width: null, height: null });
  });

  it.each(['3000000000', '9'.repeat(400), '1000001px'])('does not know a size that is too large to be true: %s', (side) => {
    expect(read(svg('', `width="${side}" height="10"`))).toEqual({ width: null, height: null });
    expect(read(svg('', `width="${side}" height="10" viewBox="0 0 24 12"`))).toEqual({ width: 24, height: 12 });
    expect(read(svg('', `viewBox="0 0 24 ${side}"`))).toEqual({ width: 24, height: null });
  });
});
