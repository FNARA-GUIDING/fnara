import type { AnnouncementContent, Block, ButtonAction } from '@fnara/contracts';
import { announcementContentSchema } from '@fnara/contracts/schemas';
import { hasEndingButton, inFormat } from './announcement';

const button = (action: ButtonAction): Block => ({ type: 'button', id: 'b', label: 'Go', style: 'primary', action });
const message = (...blocks: Block[]): AnnouncementContent => ({ format: 'modal', size: 'large', dismissible: false, blocks });
const text: Block = { type: 'text', id: 't', text: 'Hello' };

it('agrees with the check before publishing about which button ends a message', () => {
  const actions: ButtonAction[] = [{ type: 'done' }, { type: 'close' }, { type: 'start_flow', flowId: 'tour' }, { type: 'open_page', url: '/a', newTab: false }, { type: 'open_page', url: '/a', newTab: true }];
  for (const content of [message(text), ...actions.map((action) => message(text, button(action)))]) {
    expect(hasEndingButton(content)).toBe(announcementContentSchema.safeParse(content).success);
  }
});

it('keeps the content in the other format, and finds the settings of the first one again', () => {
  const was = message(text, button({ type: 'done' }));
  const banner = inFormat(was, 'banner');
  expect(banner).toEqual({ format: 'banner', position: 'top', mode: 'push', color: 'brand', dismissible: false, blocks: was.blocks });
  expect(announcementContentSchema.safeParse(banner).success).toBe(true);
  expect(inFormat(banner, 'modal', was)).toEqual(was);
  expect(inFormat(banner, 'modal')).toEqual({ ...was, size: 'medium' });
  expect(inFormat(was, 'modal', banner)).toBe(was);
});
