import { z } from 'zod';

const MAX_LENGTH = 300;
const LOCAL = /^(localhost|127\.0\.0\.1)(:|\/|$)/i;

/** The `Origin` header, when it names a website. Not for `null`, which a sandboxed frame or a local file sends. */
export function websiteOf(header: string | undefined): string | undefined {
  if (!header || header.length > MAX_LENGTH || !/^https?:/.test(header) || !URL.canParse(header)) return undefined;
  return new URL(header).origin === header ? header : undefined;
}

/** `https://*.example.com` covers every subdomain, at any depth, but not `https://example.com`. */
export function covers(allowed: string, origin: string): boolean {
  const [start, end] = allowed.split('*') as [string, string?];
  if (end === undefined) return allowed === origin;
  return origin.length > allowed.length - 1 && origin.startsWith(start) && origin.endsWith(end);
}

/** Takes what people type or paste, such as `example.com/pricing`, and gives the origin to store. */
const originSchema = z.string().max(MAX_LENGTH).transform((given, ctx) => {
  const typed = given.trim();
  const address = /^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `${LOCAL.test(typed) ? 'http' : 'https'}://${typed}`;
  // A star is no part of an address, so a name stands in for it while the rest is checked.
  const wildcard = /^https?:\/\/\*\./i.test(address);
  const plain = wildcard ? address.replace('*', 'star') : address;
  const url = URL.canParse(plain) ? new URL(plain) : undefined;
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password || url.hostname.includes('*')) {
    ctx.addIssue('Write a website like https://app.example.com, https://*.example.com or http://localhost:4200');
    return z.NEVER;
  }
  if (wildcard && url.hostname.split('.').filter(Boolean).length < 3) {
    ctx.addIssue('This would allow far too many websites. Write it like https://*.example.com');
    return z.NEVER;
  }
  return wildcard ? url.origin.replace('//star.', '//*.') : url.origin;
});

export const websiteSchema = z.object({ origin: originSchema });
