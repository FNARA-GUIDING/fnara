import { TEXT_FIELDS } from '@fnara/contracts/schemas';

/** A copy with the translated texts in it, line by line. `at` is where the value is: the start of its keys (`Translation` in the contracts). */
export function localized<T>(value: T, at: string, texts: Record<string, string>): T {
  if (Array.isArray(value)) return value.map((entry: { id: string }) => localized(entry, `${at}.${entry.id}`, texts)) as T;
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([field, inside]) => {
      const key = `${at}.${field}`;
      if (typeof inside === 'string' && TEXT_FIELDS.has(field) && Object.hasOwn(texts, key)) return [field, texts[key]];
      return [field, localized<unknown>(inside, key, texts)];
    }),
  ) as T;
}
