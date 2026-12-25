const two = (part: number) => String(part).padStart(2, '0');

/** For `<input type="datetime-local">`, which has no zone: the time on the clock of whoever looks. */
export function toLocal(iso: string | undefined): string {
  if (!iso) return '';
  const time = new Date(iso);
  return `${String(time.getFullYear()).padStart(4, '0')}-${two(time.getMonth() + 1)}-${two(time.getDate())}T${two(time.getHours())}:${two(time.getMinutes())}`;
}

/** Undefined for an empty field. */
export const fromLocal = (local: string): string | undefined => (local ? new Date(local).toISOString() : undefined);

/** `Africa/Tunis, GMT+01:00`. The offset is that of the day itself, because it changes with summer time. */
export function zoneText(iso?: string): string {
  const format = new Intl.DateTimeFormat('en', { timeZoneName: 'longOffset' });
  const offset = format.formatToParts(iso ? new Date(iso) : new Date()).find(({ type }) => type === 'timeZoneName')?.value;
  return `${format.resolvedOptions().timeZone}, ${offset}`;
}

/** `Feb 3, 2027, 10:00 AM (Africa/Tunis, GMT+01:00)`. */
export const dateAndZone = (iso: string) => `${new Date(iso).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })} (${zoneText(iso)})`;
