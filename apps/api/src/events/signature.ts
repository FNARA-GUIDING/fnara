import { createHmac, timingSafeEqual } from 'node:crypto';
import type { EventPerson } from '@fnara/contracts';
import { ApiError } from '../http/api-error.js';
import type { ProjectKeys } from '../keys/project-keys.js';

/** Whether `hash` is the HMAC-SHA256 of the person's id, as hex, made with one of the secrets. */
export function isSigned(personId: string, hash: string | undefined, secrets: string[]): boolean {
  const given = Buffer.from(hash ?? '', 'hex');
  return secrets.some((secret) => {
    const expected = createHmac('sha256', secret).update(personId).digest();
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** With a signing secret, a known person needs a signature. Without one, anybody could pretend to be them. */
export async function checkSignature(keys: ProjectKeys, projectId: string, person: EventPerson): Promise<void> {
  if (person.type === 'anonymous') return;
  const secrets = await keys.signingSecrets(projectId);
  if (secrets.length && !isSigned(person.id, person.hash, secrets)) {
    throw new ApiError('forbidden', 'This person is not signed. Make the hash on your server with the signing secret of the workspace.');
  }
}
