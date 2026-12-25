import type { AnnouncementContent } from '@fnara/contracts';

type Of<F extends AnnouncementContent['format']> = Extract<AnnouncementContent, { format: F }>;
export type Message = Of<'modal'>;
export type Banner = Of<'banner'>;

/** The other format, with the same blocks. What only `was` had comes back from `before`, when it had that format earlier. */
export function inFormat(was: AnnouncementContent, format: AnnouncementContent['format'], before?: AnnouncementContent): AnnouncementContent {
  if (was.format === format) return was;
  const { dismissible, blocks } = was;
  if (format === 'modal') return { format, size: before?.format === format ? before.size : 'medium', dismissible, blocks };
  const { position, mode, color } = before?.format === format ? before : ({ position: 'top', mode: 'push', color: 'brand' } as const);
  return { format, position, mode, color, dismissible, blocks };
}

/** Whether a button takes it away. One that opens a page does not count: that can be a new tab, or a link that fails. */
export const hasEndingButton = ({ blocks }: AnnouncementContent): boolean =>
  // An old draft can be without blocks.
  (blocks ?? []).some((block) => block.type === 'button' && ['done', 'close', 'start_flow'].includes(block.action.type));
