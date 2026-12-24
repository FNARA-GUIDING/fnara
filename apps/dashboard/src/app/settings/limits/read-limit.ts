/** The whole number in a field, undefined for an empty one, and null when it is wrong. A number field that holds letters has an empty value too. */
export function readLimit({ value, validity }: Pick<HTMLInputElement, 'value' | 'validity'>, max: number): number | undefined | null {
  if (validity.badInput) return null;
  if (value.trim() === '') return undefined;
  const limit = Number(value);
  return Number.isInteger(limit) && limit >= 1 && limit <= max ? limit : null;
}
