import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import type { Guide, StudioLink, StudioSlot } from '@fnara/contracts';
import { Api } from '../../core/api/api';
import { ApiFailure, failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { GuideEditor, SAVE_TIMEOUT_MS } from '../guide-editor';
import { elementAt, withElement } from './slots';

/** Between two looks for the pick. */
export const LOOK_EVERY_MS = 3000;
/** The link works for 5 minutes, and the session it starts for 60. */
export const WAIT_MS = 65 * 60_000;
const LIMIT = { timeout: SAVE_TIMEOUT_MS };

/**
 * Opens the customer's site with the studio, and waits for the pick, which the API saves to the draft. One per guide
 * page, so it goes on while the person looks at another tab of the guide, and ends when they leave.
 */
@Injectable()
export class StudioWait {
  private readonly api = inject(Api);
  private readonly current = inject(CurrentWorkspace);
  private readonly editor = inject(GuideEditor);

  /** The element that the last words below are about. */
  readonly slot = signal<StudioSlot | null>(null);
  /** A link is being made. */
  readonly opening = signal(false);
  /** Why it did not open, or why the waiting ended without a pick. */
  readonly problem = signal('');
  /** The browser refused the address, by the API's words. */
  readonly refused = signal('');
  /** Why the last look for the pick did not work. It is tried again. */
  readonly unreachable = signal('');

  private tab: Window | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private until = 0;
  private looking = false;
  private left = false;
  private readonly onFocus = () => void this.look();

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.left = true;
      this.stop();
      // Still empty: its address never came.
      this.tab?.close();
    });
  }

  /** From a click or a key, and before anything is awaited: a browser opens a tab only then. */
  async open(slot: StudioSlot, pageUrl: string): Promise<void> {
    if (this.opening()) return;
    this.stop();
    this.slot.set(slot);
    this.problem.set('');
    this.refused.set('');
    if (this.editor.conflict()) return this.problem.set(NOT_SAVED);
    const tab = window.open('', '_blank');
    if (!tab) return this.problem.set('Your browser blocked the new tab. Allow pop-ups for this dashboard, then try again.');
    // The website gets no handle on the dashboard.
    tab.opener = null;
    tab.document.title = 'Opening your site…';
    tab.document.body.textContent = 'Opening your site…';
    this.tab = tab;
    this.opening.set(true);
    try {
      // The API gives a link only for an element that the saved guide asks for.
      if (!elementAt(this.editor.draft(), slot)) {
        this.editor.change((draft) => withElement(draft, slot, { selectors: [], grade: 'missing' }) ?? draft);
      }
      await this.editor.flush();
      if (this.left) return;
      if (this.editor.conflict() || this.editor.problem()) return this.fail(NOT_SAVED);
      const { url } = await this.api.post<StudioLink>(this.path('/studio-links'), { pageUrl, slot }, LIMIT);
      if (this.left) return;
      if (tab.closed) return this.fail('The tab was closed before your site opened. Try again.');
      this.wait(slot);
      // The only place the address with the token goes to.
      tab.location.replace(url);
      this.tab = null;
    } catch (error) {
      const field = error instanceof ApiFailure && error.fields.find(({ path }) => path === 'pageUrl');
      if (field) this.refused.set(field.message);
      this.fail(field ? '' : failureMessage(error));
    } finally {
      this.opening.set(false);
    }
  }

  stop(problem = ''): void {
    clearTimeout(this.timer);
    window.removeEventListener('focus', this.onFocus);
    this.editor.awaited.set(null);
    this.unreachable.set('');
    this.problem.set(problem);
  }

  private fail(problem: string): void {
    this.tab?.close();
    this.tab = null;
    this.problem.set(problem);
  }

  private wait(slot: StudioSlot): void {
    this.until = Date.now() + WAIT_MS;
    this.editor.awaited.set(slot);
    window.addEventListener('focus', this.onFocus);
    this.later();
  }

  private later(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.look(), LOOK_EVERY_MS);
  }

  private async look(): Promise<void> {
    const slot = this.editor.awaited();
    if (!slot || this.looking) return;
    if (Date.now() >= this.until) return this.stop('The studio session is over, so we stopped waiting. Pick again to go on.');
    if (!elementAt(this.editor.draft(), slot)) return this.stop('The guide no longer asks for this element, so we stopped waiting.');
    this.looking = true;
    clearTimeout(this.timer);
    try {
      const latest = await this.api.get<Guide>(this.path(), LIMIT);
      this.unreachable.set('');
      // Stopped, or started again, while it was on its way.
      if (this.editor.awaited() !== slot) return;
      if (latest.stage === 'archived') return this.stop('This guide was archived, so we stopped waiting.');
      await this.editor.takePick(latest);
    } catch (error) {
      if (this.editor.awaited() !== slot) return;
      // Deleted, or the person is out of the workspace.
      if (error instanceof ApiFailure && error.code === 'not_found') return this.stop(error.message);
      this.unreachable.set(failureMessage(error));
    } finally {
      this.looking = false;
      // The pick ends the waiting.
      if (this.editor.awaited()) this.later();
      else window.removeEventListener('focus', this.onFocus);
    }
  }

  private path(end = ''): string {
    return this.current.apiPath(`/guides/${this.editor.guide()!.id}${end}`);
  }
}

const NOT_SAVED = 'Your changes are not saved, so your site cannot be opened yet. See the message at the top of this page.';
