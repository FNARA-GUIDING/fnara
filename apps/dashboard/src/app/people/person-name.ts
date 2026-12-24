import type { PersonSummary, TraitValue } from '@fnara/contracts';

const text = (value: TraitValue | undefined): string | undefined => (value === undefined || value === null || value === '' ? undefined : String(value));

/** Like the search box: the name, else the email, else the id. Somebody who is not signed in only has a random id, so a part of it is enough. */
export function personName({ traits, externalId, type }: Pick<PersonSummary, 'traits' | 'externalId' | 'type'>): string {
  return text(traits['name']) ?? text(traits['email']) ?? (type === 'anonymous' ? `Visitor ${externalId.slice(0, 8)}` : externalId);
}

/** What stands under the name: the email, or else the id, unless that is the name already. */
export function personNote(person: Pick<PersonSummary, 'traits' | 'externalId' | 'type'>): string | undefined {
  if (person.type === 'anonymous') return 'Not signed in';
  const note = text(person.traits['email']) ?? person.externalId;
  return note === personName(person) ? undefined : note;
}
