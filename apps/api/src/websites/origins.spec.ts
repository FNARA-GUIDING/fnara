import { covers, websiteOf, websiteSchema } from './origins.js';

const stored = (origin: string) => websiteSchema.safeParse({ origin }).data?.origin;

describe('a website that someone types', () => {
  it.each([
    ['https://app.example.com', 'https://app.example.com'],
    [' HTTPS://App.Example.com:443/pricing?a=1#top ', 'https://app.example.com'],
    ['example.com', 'https://example.com'],
    ['*.example.com', 'https://*.example.com'],
    ['https://*.Example.com:8443/', 'https://*.example.com:8443'],
    ['http://localhost:4200', 'http://localhost:4200'],
    ['localhost:4200/home', 'http://localhost:4200'],
    ['http://127.0.0.1:80', 'http://127.0.0.1'],
    ['https://bücher.example', 'https://xn--bcher-kva.example'],
  ])('%s is stored as %s', (typed, expected) => expect(stored(typed)).toBe(expected));

  it.each(['', '*', 'https://*', 'https://*.com', 'https://*.', 'https://a.*.example.com', 'https://a*.example.com', 'https://*.*.example.com', 'ftp://example.com', 'javascript:alert(1)', 'https://user@example.com', 'https://*.1.2.3.4', 'null://x', `https://${'a'.repeat(300)}.com`])(
    '%s is refused',
    (typed) => expect(stored(typed)).toBeUndefined(),
  );
});

describe('covers', () => {
  it.each([
    ['https://app.example.com', 'https://app.example.com', true],
    ['https://app.example.com', 'http://app.example.com', false],
    ['https://app.example.com', 'https://app.example.com:8443', false],
    ['https://app.example.com', 'https://app.example.com.evil.test', false],
    ['http://localhost:4200', 'http://localhost:4201', false],
    ['https://*.example.com', 'https://app.example.com', true],
    ['https://*.example.com', 'https://a.b.example.com', true],
    ['https://*.example.com', 'https://example.com', false],
    ['https://*.example.com', 'https://.example.com', false],
    ['https://*.example.com', 'https://evilexample.com', false],
    ['https://*.example.com', 'http://app.example.com', false],
    ['https://*.example.com', 'https://app.example.com:8443', false],
    ['https://*.example.com:8443', 'https://app.example.com:8443', true],
  ])('%s and %s: %s', (allowed, origin, expected) => expect(covers(allowed, origin)).toBe(expected));
});

describe('websiteOf', () => {
  it('takes only what a browser sends for a website', () => {
    expect(websiteOf('https://app.example.com')).toBe('https://app.example.com');
    for (const header of [undefined, '', 'null', 'https://app.example.com/', 'https://evil.test/.example.com', 'https://a@app.example.com', 'chrome-extension://abc', 'nonsense', `https://${'a'.repeat(300)}`]) {
      expect(websiteOf(header)).toBeUndefined();
    }
  });
});
