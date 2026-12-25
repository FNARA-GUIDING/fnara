import type { Confirm } from '../ui/confirm/confirm';
import type { GuideEditor } from './guide-editor';

/** How long leaving waits for a save that is the only copy. */
const LEAVE_WAIT_MS = 3000;

export type Saving = Pick<GuideEditor, 'conflict' | 'draftChanged' | 'flush' | 'keepFailed' | 'keepMine' | 'problem' | 'state' | 'takeTheirs'>;

/** Nothing is lost by leaving, except when the browser could not keep a copy. */
export const losesChanges = (editor: Saving) => editor.keepFailed() && editor.state() !== 'saved';

/** For the route of a page with a draft. */
export async function canLeaveDraft(editor: Saving, confirm: Confirm): Promise<boolean> {
  if (!losesChanges(editor)) return true;
  const waited = new Promise<false>((resolve) => setTimeout(resolve, LEAVE_WAIT_MS, false));
  if (await Promise.race([editor.flush(), waited])) return true;
  return confirm.ask({
    title: 'Leave without saving?',
    text: 'Your changes are not saved, and this browser cannot keep them. If you leave, they are lost.',
    action: 'Leave page',
    danger: true,
  });
}
