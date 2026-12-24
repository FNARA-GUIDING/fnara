import { createHmac, timingSafeEqual } from 'node:crypto';

/** Whether `hash` is the HMAC-SHA256 of the person's id, as hex, made with one of the secrets. */
export function isSigned(personId: string, hash: string | undefined, secrets: string[]): boolean {
  const given = Buffer.from(hash ?? '', 'hex');
  return secrets.some((secret) => {
    const expected = createHmac('sha256', secret).update(personId).digest();
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
