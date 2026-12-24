import { MAX_ORIGIN_LENGTH } from '@fnara/contracts/schemas';

/** The `Origin` header, when it names a website. Not for `null`, which a sandboxed frame or a local file sends. */
export function websiteOf(header: string | undefined): string | undefined {
  if (!header || header.length > MAX_ORIGIN_LENGTH || !/^https?:/.test(header) || !URL.canParse(header)) return undefined;
  return new URL(header).origin === header ? header : undefined;
}

/** `https://*.example.com` covers every subdomain, at any depth, but not `https://example.com`. */
export function covers(allowed: string, origin: string): boolean {
  const [start, end] = allowed.split('*') as [string, string?];
  if (end === undefined) return allowed === origin;
  return origin.length > allowed.length - 1 && origin.startsWith(start) && origin.endsWith(end);
}
