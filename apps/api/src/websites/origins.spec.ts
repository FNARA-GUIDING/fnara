import { covers, websiteOf } from './origins.js';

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
