import { describe, expect, it } from 'vitest';
import { websiteSchema } from './index.js';

const stored = (origin: string) => websiteSchema.safeParse({ origin }).data?.origin;

describe('a website that someone types', () => {
  it.each([
    ['https://app.example.com', 'https://app.example.com'],
    [' HTTPS://App.Example.com:443/pricing?a=1#top ', 'https://app.example.com'],
    ['example.com', 'https://example.com'],
    [`https://app.example.com/?next=${'a'.repeat(400)}`, 'https://app.example.com'],
    ['*.example.com', 'https://*.example.com'],
    ['https://*.Example.com:8443/', 'https://*.example.com:8443'],
    ['http://localhost:4200', 'http://localhost:4200'],
    ['localhost:4200/home', 'http://localhost:4200'],
    ['http://127.0.0.1:80', 'http://127.0.0.1'],
    ['https://bücher.example', 'https://xn--bcher-kva.example'],
  ])('%s is stored as %s', (typed, expected) => expect(stored(typed)).toBe(expected));

  it.each(['', '*', 'https://*', 'https://*.com', 'https://*.', 'https://a.*.example.com', 'https://a*.example.com', 'https://*.*.example.com', 'ftp://example.com', 'javascript:alert(1)', 'https://user@example.com', 'https://*.1.2.3.4', 'null://x', '/login', '//example.com', `https://${'a'.repeat(300)}.com`])(
    '%s is refused',
    (typed) => expect(stored(typed)).toBeUndefined(),
  );
});
