import { Injectable, computed, inject, signal } from '@angular/core';
import type { Guide } from '@fnara/contracts';
import { Api } from '../core/api/api';
import { ApiFailure, failureMessage } from '../core/api/api-failure';
import { AuthService } from '../core/auth/auth.service';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { Toasts } from '../ui/toasts/toasts';

/** Of whichever type the guide is. */
export type Draft = Guide['draft'];

/** Waits for a pause in the typing. */
export const SAVE_AFTER_MS = 800;
/** Before a save that did not reach the server is tried again. */
export const RETRY_AFTER_MS = 5000;

/** What this browser keeps of changes that the server does not have yet. */
interface Unsaved {
  /** That `draft` started from. */
  revision: number;
  draft?: Draft;
  name?: string;
  /** The name it replaces: a teammate's later rename wins. */
  nameWas?: string;
}

/** The same content, in whatever order the keys are. The database does not keep the order. */
const same = (a: unknown, b: unknown) => ordered(a) === ordered(b);
const ordered = (value: unknown) =>
  JSON.stringify(value, (_, part: unknown) => (part && typeof part === 'object' && !Array.isArray(part) ? Object.fromEntries(Object.entries(part).sort()) : part));

/** Without the advice to reload: the page offers buttons instead. */
const whoSaved = (error: ApiFailure) => error.message.replace(/ Reload to .*$/, '');

/**
 * The guide of one guide page. The tabs inject it: read `draft()` and give every change to `change()`, which saves it.
 *
 * Nothing that was typed gets lost: each change is kept in the browser until the server has it, so it also survives a
 * reload without a network. When a teammate saved first, nothing is overwritten until the person chooses.
 */
@Injectable()
export class GuideEditor {
  private readonly api = inject(Api);
  private readonly toasts = inject(Toasts);
  private readonly current = inject(CurrentWorkspace);
  private readonly account = inject(AuthService).account()?.id;

  /** As the server last said it is. Its `draft` and `name` may be behind: show `draft()` and `name()`. */
  readonly guide = signal<Guide | undefined>(undefined);
  readonly draft = signal<Draft>(undefined as unknown as Draft);
  readonly name = signal('');
  readonly draftChanged = signal(false);
  private readonly nameChanged = signal(false);
  private readonly saving = signal(false);
  /** Why nothing is saved until the person chooses between their version and the teammate's. */
  readonly conflict = signal('');
  /** Why the last save did not work. */
  readonly problem = signal('');
  readonly state = computed<'saved' | 'saving' | 'unsaved'>(() => {
    if (this.saving()) return 'saving';
    return this.draftChanged() || this.nameChanged() || this.conflict() ? 'unsaved' : 'saved';
  });

  /** That the draft started from. Only saving, restoring and a choice after a conflict move it. */
  private revision = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private closed = false;
  /** What this editor last kept in the browser. */
  private kept: string | null = null;
  /** The browser refused to keep a copy. */
  keepFailed = false;

  open(guide: Guide): void {
    this.guide.set(guide);
    this.draft.set(guide.draft);
    this.name.set(guide.name);
    this.draftChanged.set(false);
    this.nameChanged.set(false);
    this.conflict.set('');
    this.revision = guide.revision;

    this.kept = this.read();
    const unsaved = this.kept ? (JSON.parse(this.kept) as Unsaved) : undefined;
    if (unsaved?.draft && !same(unsaved.draft, guide.draft)) {
      this.draft.set(unsaved.draft);
      this.draftChanged.set(true);
      if (unsaved.revision !== guide.revision) {
        this.revision = unsaved.revision;
        this.conflict.set(`${guide.savedBy ?? 'Someone'} saved this guide after you made changes that were not saved.`);
      }
    }
    if (unsaved?.name && unsaved.nameWas === guide.name) {
      this.name.set(unsaved.name);
      this.nameChanged.set(true);
    }
    this.keep();
    void this.flush();
  }

  change(change: (draft: Draft) => Draft): void {
    this.draft.update(change);
    this.draftChanged.set(true);
    this.later();
  }

  rename(name: string): void {
    this.name.set(name);
    this.nameChanged.set(!!name.trim() && name.trim() !== this.guide()?.name);
    this.later();
  }

  /** A name cannot be empty: the last saved one comes back. */
  endRename(): void {
    if (!this.name().trim()) this.name.set(this.guide()!.name);
    void this.flush();
  }

  /** Saves what waits, now. True when the server has everything. */
  async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    while (this.running) await this.running;
    if ((this.draftChanged() || this.nameChanged()) && !this.conflict()) {
      this.running = this.save().finally(() => (this.running = undefined));
      await this.running;
    }
    return this.state() === 'saved';
  }

  /** A newer answer about the guide, after an action. It does not touch changes that are not saved. */
  apply(guide: Guide): void {
    const draftWas = this.guide()?.draft;
    this.guide.set(guide);
    if (!this.nameChanged()) this.name.set(guide.name);
    // Nobody else saved in between.
    if (guide.revision === this.revision && !this.draftChanged() && !same(draftWas, guide.draft)) this.draft.set(guide.draft);
  }

  /** Copies an old version into the draft. Gives the draft it replaced, or nothing when it did not work. */
  async restore(version: number): Promise<Draft | undefined> {
    if (!(await this.flush())) {
      this.toasts.show('Your changes are not saved yet. Try again in a moment.');
      return;
    }
    const before = this.draft();
    try {
      this.take(await this.api.post<Guide>(this.path(`/versions/${version}/restore`), { revision: this.revision }));
      return before;
    } catch (error) {
      if (error instanceof ApiFailure && error.code === 'conflict') this.conflict.set(whoSaved(error));
      else this.toasts.show(failureMessage(error));
      return;
    }
  }

  /** After a conflict: saves this version over the teammate's. */
  async keepMine(): Promise<void> {
    try {
      const latest = await this.api.get<Guide>(this.path());
      this.revision = latest.revision;
      this.guide.set(latest);
      this.conflict.set('');
      await this.flush();
    } catch (error) {
      this.toasts.show(failureMessage(error));
    }
  }

  /** After a conflict: shows the teammate's version. Undo brings this one back. */
  async takeTheirs(): Promise<void> {
    const mine = this.draftChanged() ? this.draft() : undefined;
    try {
      this.take(await this.api.get<Guide>(this.path()));
      this.conflict.set('');
      this.keep();
      this.toasts.show('You now see their version', mine && (() => this.change(() => mine)));
    } catch (error) {
      this.toasts.show(failureMessage(error));
    }
  }

  /** When the page is left. What is not saved stays in the browser for the next time. */
  async close(): Promise<void> {
    const saved = await this.flush();
    this.closed = true;
    clearTimeout(this.timer);
    if (!saved) this.toasts.show('Not saved yet. Your changes are kept in this browser.');
  }

  private later(): void {
    this.keep();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_AFTER_MS);
  }

  /** Shows the server's draft in place of this one. */
  private take(guide: Guide): void {
    this.revision = guide.revision;
    this.draft.set(guide.draft);
    this.draftChanged.set(false);
    this.problem.set('');
    this.apply(guide);
    void this.current.waiting.reload();
  }

  private async save(): Promise<void> {
    this.saving.set(true);
    try {
      if (this.nameChanged()) {
        const guide = await this.api.patch<Guide>(this.path(), { name: this.name().trim() });
        this.guide.set(guide);
        // Typed on, maybe back to the old name.
        this.nameChanged.set(!!this.name().trim() && this.name().trim() !== guide.name);
        this.keep();
      }
      if (this.draftChanged()) await this.saveDraft(this.draft());
      this.keep();
      this.problem.set('');
      // Typed on while it was saving.
      if (!this.closed && (this.draftChanged() || this.nameChanged())) this.timer = setTimeout(() => void this.flush(), SAVE_AFTER_MS);
    } catch (error) {
      if (error instanceof ApiFailure && error.code === 'conflict') {
        this.conflict.set(whoSaved(error));
      } else {
        this.problem.set(failureMessage(error));
        // Refused, not just out of reach: the same change would be refused again.
        const refused = error instanceof ApiFailure && ['invalid_input', 'not_found', 'forbidden', 'too_large'].includes(error.code);
        if (!refused && !this.closed) this.timer = setTimeout(() => void this.flush(), RETRY_AFTER_MS);
      }
    } finally {
      this.saving.set(false);
    }
  }

  private async saveDraft(draft: Draft): Promise<void> {
    let guide: Guide;
    try {
      guide = await this.api.put<Guide>(this.path('/draft'), { revision: this.revision, draft });
    } catch (error) {
      if (!(error instanceof ApiFailure && error.code === 'conflict')) throw error;
      // It can be our own save: the server got it, and the answer got lost with the network.
      guide = await this.api.get<Guide>(this.path());
      if (!same(guide.draft, draft)) throw error;
    }
    this.revision = guide.revision;
    this.guide.set(guide);
    if (this.draft() === draft) this.draftChanged.set(false);
    if (guide.stage === 'published') void this.current.waiting.reload();
  }

  private path(end = ''): string {
    return this.current.apiPath(`/guides/${this.guide()!.id}${end}`);
  }

  private get key(): string {
    return `fnara.unsaved.${this.account}.${this.guide()!.id}`;
  }

  private read(): string | null {
    try {
      return localStorage.getItem(this.key);
    } catch {
      return null;
    }
  }

  private keep(): void {
    const unsaved: Unsaved | undefined =
      this.draftChanged() || this.nameChanged()
        ? {
            revision: this.revision,
            ...(this.draftChanged() && { draft: this.draft() }),
            ...(this.nameChanged() && { name: this.name(), nameWas: this.guide()!.name }),
          }
        : undefined;
    try {
      if (unsaved) {
        // A closed editor must not replace what a newer one of the same guide keeps.
        if (this.closed) return;
        this.kept = JSON.stringify(unsaved);
        localStorage.setItem(this.key, this.kept);
      } else if (this.kept && this.read() === this.kept) {
        localStorage.removeItem(this.key);
        this.kept = null;
      }
      this.keepFailed = false;
    } catch {
      this.keepFailed = true;
    }
  }
}
