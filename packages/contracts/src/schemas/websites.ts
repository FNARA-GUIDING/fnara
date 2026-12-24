import { z } from 'zod';

/** Browsers and Node both have it. This package is compiled without the types of either. */
declare const URL: {
  new (address: string): { origin: string; hostname: string; username: string; password: string };
  canParse(address: string): boolean;
};

/** The API ignores a longer `Origin` header, so a longer website would never match. */
export const MAX_ORIGIN_LENGTH = 300;
const LOCAL = /^(localhost|127\.0\.0\.1)(:|\/|$)/i;

/** Takes what people type or paste, such as `example.com/pricing`, and gives the origin to store. */
export const originSchema = z.string().max(2000).transform((given, ctx) => {
  const typed = given.trim();
  const address = /^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `${LOCAL.test(typed) ? 'http' : 'https'}://${typed}`;
  // A star is no part of an address, so a name stands in for it while the rest is checked.
  const wildcard = /^https?:\/\/\*\./i.test(address);
  const plain = wildcard ? address.replace('*', 'star') : address;
  const url = URL.canParse(plain) ? new URL(plain) : undefined;
  if (!url || url.origin.length > MAX_ORIGIN_LENGTH || !/^https?:\/\/[^/\\]/i.test(address) || url.username || url.password || url.hostname.includes('*')) {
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

/** `https://*.example.com` covers every subdomain, at any depth, but not `https://example.com`. */
export function covers(allowed: string, origin: string): boolean {
  const [start, end] = allowed.split('*') as [string, string?];
  if (end === undefined) return allowed === origin;
  return origin.length > allowed.length - 1 && origin.startsWith(start) && origin.endsWith(end);
}
