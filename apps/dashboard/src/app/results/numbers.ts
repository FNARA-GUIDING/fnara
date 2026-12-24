import type { Compared } from '@fnara/contracts';
import type { Stat } from '../ui/stats/stats';

export const count = (value: number): string => value.toLocaleString('en');

export const people = (value: number): string => `${count(value)} ${value === 1 ? 'person' : 'people'}`;

/** From 0 to 100. Null when there is nobody to compare with. Somebody can complete today what they saw before the period, so it stops at 100. */
export const percentage = (part: number, whole: number): number | null => (whole ? Math.min(100, (part / whole) * 100) : null);

/** `48%`. A few people out of very many are not nobody. */
export function percentText(value: number | null): string {
  if (value === null) return 'No data yet';
  return value > 0 && value < 1 ? 'Under 1%' : `${Math.round(value)}%`;
}

type Note = Pick<Stat, 'note' | 'trend'>;

/** Against the same number of days before. */
export function change({ now, before }: Compared): Note {
  if (now === before) return { note: 'Same as before' };
  if (!before) return { note: 'None before' };
  const percent = Math.round((now / before - 1) * 100);
  if (!percent) return { note: 'About the same as before' };
  return { note: `${count(Math.abs(percent))}% ${percent > 0 ? 'more' : 'less'} than before`, trend: percent > 0 ? 'up' : 'down' };
}

/** How many of those who saw a guide completed it, now and before. */
export function completion(completed: Compared, seen: Compared): Pick<Stat, 'value' | 'note' | 'trend'> {
  const [now, before] = [percentage(completed.now, seen.now), percentage(completed.before, seen.before)];
  const value = percentText(now);
  if (now === null) return { value: 'None' };
  if (before === null) return { value, note: 'No data before' };
  const points = Math.round(now) - Math.round(before);
  if (!points) return { value, note: 'Same as before' };
  return { value, note: `${Math.abs(points)} ${Math.abs(points) === 1 ? 'point' : 'points'} ${points > 0 ? 'more' : 'less'} than before`, trend: points > 0 ? 'up' : 'down' };
}
