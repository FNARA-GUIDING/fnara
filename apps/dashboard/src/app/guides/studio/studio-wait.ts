import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import type { Guide, StudioLink, StudioSlot } from '@fnara/contracts';
import { Api } from '../../core/api/api';
import { ApiFailure, failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Toasts } from '../../ui/toasts/toasts';
import { GuideEditor, SAVE_TIMEOUT_MS } from '../guide-editor';
import { elementAt, withElement } from './slots';

/** Between two looks for the pick. */
export const LOOK_EVERY_MS = 3000;
/** After one, for the person picking again. */
export const LOOK_AGAIN_MS = 10_000;
/** After "too many requests" that does not say how long to wait. */
export const BUSY_MS = 60_000;
/** The longest that such an answer can hold the looking up. */
export const MAX_PAUSE_MS = 5 * 60_000;
/** Looks after the time is over, while they do not get through: the network is often not back right after a sleep. */
export const LAST_TRIES = 5;
/** The link works for 5 minutes, and the session it starts for 60. */
export const WAIT_MS = 65 * 60_000;
const LIMIT = { timeout: SAVE_TIMEOUT_MS };

/**
 * Opens the customer's site with the studio, and waits for the pick, which the API saves to the draft. After one it goes on
 * looking while the session lasts: the studio offers to pick again. One per guide page, so it goes on while the person
 * looks at another tab of the guide, and ends when they leave.
 */
@Injectable()
export class StudioWait {
  private readonly api = inject(Api);
  private readonly current = inject(CurrentWorkspace);
  private readonly editor = inject(GuideEditor);
  private readonly toasts = inject(Toasts);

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
  /** The API asked to be left alone until then. */
  private notBefore = 0;
  private lastTries = 0;
  private looking = false;
  private left = false;
  /** The window got the focus, or the page is shown again. */
  private readonly onBack = () => void this.look();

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
    // An earlier session is looked after until the new link is there.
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
    this.unlisten();
    if (problem) this.slot.set(this.editor.awaited());
    this.editor.watch(null);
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
    this.notBefore = 0;
    this.lastTries = 0;
    this.editor.watch(slot);
    window.addEventListener('focus', this.onBack);
    document.addEventListener('visibilitychange', this.onBack);
    this.later();
  }

  private unlisten(): void {
    window.removeEventListener('focus', this.onBack);
    document.removeEventListener('visibilitychange', this.onBack);
  }

  private later(): void {
    clearTimeout(this.timer);
    const usual = this.editor.picks() ? LOOK_AGAIN_MS : LOOK_EVERY_MS;
    this.timer = setTimeout(() => void this.look(), Math.max(usual, this.notBefore - Date.now()));
  }

  private async look(): Promise<void> {
    const slot = this.editor.awaited();
    // Nobody sees a hidden page: it looks when it is shown again.
    if (!slot || this.looking || document.visibilityState === 'hidden') return;
    // Looked at once more also after the time: the computer can have slept through a pick.
    const { until } = this;
    const over = Date.now() >= until;
    if (Date.now() < this.notBefore) return this.later();
    let missed = false;
    if (!elementAt(this.editor.draft(), slot)) return this.slotGone();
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
      const busy = error instanceof ApiFailure && error.code === 'too_many_requests';
      missed = busy || (error instanceof ApiFailure && error.code === 'unreachable');
      const pause = busy ? Math.min(error.retryAfter ? error.retryAfter * 1000 : BUSY_MS, MAX_PAUSE_MS) : over ? LOOK_AGAIN_MS : 0;
      this.notBefore = Date.now() + pause;
      this.unreachable.set(failureMessage(error));
    } finally {
      this.looking = false;
      // A look that was under way when a new link was made says nothing about its time. Quietly, after a pick.
      const last = over && this.until === until && this.editor.awaited() === slot && !(missed && ++this.lastTries < LAST_TRIES);
      if (last) this.stop(this.editor.picks() ? '' : 'The studio session is over, so we stopped waiting. Pick again to go on.');
      if (this.editor.awaited()) this.later();
      else this.unlisten();
    }
  }

  /** The form with the element can be gone too, so it is also said at the bottom of the screen. */
  private slotGone(): void {
    const words = 'The guide no longer asks for this element, so we stopped looking for a pick.';
    this.stop(words);
    this.toasts.show(words);
  }

  private path(end = ''): string {
    return this.current.apiPath(`/guides/${this.editor.guide()!.id}${end}`);
  }
}

const NOT_SAVED = 'Your changes are not saved, so your site cannot be opened yet. See the message at the top of this page.';
