import type { ProjectKeyKind } from '@fnara/contracts';

/** What stops working when the key before it ends, and when that is. */
export function whatStops(kind: ProjectKeyKind, keepOldForDays: number): string {
  const when = keepOldForDays === 0 ? 'Within a minute' : keepOldForDays === 1 ? 'After 1 day' : `After ${keepOldForDays} days`;
  return kind === 'public'
    ? `${when}, sites that still have the old key stop sending results, and what people saw no longer follows them to other devices. Guides keep showing.`
    : `${when}, hashes made with the old secret are refused. Until your server uses the new one, we store nothing about the people you identify. Guides keep showing.`;
}
