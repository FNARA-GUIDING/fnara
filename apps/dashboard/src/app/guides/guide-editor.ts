import { Injectable, computed, inject, signal } from '@angular/core';
import type { Guide, GuideStage } from '@fnara/contracts';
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
/** After this long without an answer, a save counts as not reaching the server. */
export const SAVE_TIMEOUT_MS = 15_000;
const LIMIT = { timeout: SAVE_TIMEOUT_MS };

/** What this browser keeps of changes that the server does not have yet. */
interface Unsaved<D> {
  /** That `draft` started from. */
  revision: number;
  draft?: D;
  /** Drafts that went out without an answer so far: the server may have one of them. */
  sent?: D[];
  name?: string;
  /** The name it replaces: a teammate's later rename wins. */
  nameWas?: string;
  /** Like `sent`, for the name. */
  nameSent?: string[];
}

/** Where this browser keeps the changes of a guide or an update that the server does not have yet. */
const unsavedKey = (account: string | undefined, guideId: string) => `fnara.unsaved.${account}.${guideId}`;

export function hasUnsaved(account: string | undefined, guideId: string): boolean {
  try {
    return localStorage.getItem(unsavedKey(account, guideId)) !== null;
  } catch {
    return false;
  }
}

/** For a guide that is gone. */
export function forgetUnsaved(account: string | undefined, guideId: string): void {
  try {
    localStorage.removeItem(unsavedKey(account, guideId));
  } catch {
    // Then there is no copy either.
  }
}

/** How many unanswered sends are remembered: the first ones, and the latest. */
const REMEMBERED = 10;
const remember = <T>(sent: T[], value: T): T[] => [...sent.slice(0, REMEMBERED - 1), value];

/** The same content, in whatever order the keys are. The database does not keep the order. */
const same = (a: unknown, b: unknown) => ordered(a) === ordered(b);
const ordered = (value: unknown) =>
  JSON.stringify(value, (_, part: unknown) => (part && typeof part === 'object' && !Array.isArray(part) ? Object.fromEntries(Object.entries(part).sort()) : part));

/** No answer came, so the server may or may not have it. */
const unanswered = (error: unknown) => error instanceof ApiFailure && error.code === 'unreachable';

/** Without the advice to reload: the page offers buttons instead. */
const whoSaved = (error: ApiFailure) => error.message.replace(/ Reload to .*$/, '');

/** What `DraftEditor` needs to know of a guide or an update. */
interface Drafted {
  id: string;
  /** An update has none: its title is in the draft. */
  name?: string;
  stage: GuideStage;
  draft: object;
  revision: number;
  savedAt: string;
  savedBy: string | null;
  hasUnpublishedChanges: boolean;
}

const nameOf = ({ name = '' }: Drafted) => name;

/**
 * The guide of one guide page, or the update of its page. What edits it injects it: read `draft()` and give every
 * change to `change()`, which saves it.
 *
 * Nothing that was typed gets lost: each change is kept in the browser until the server has it, so it also survives a
 * reload without a network. When a teammate saved first, nothing is overwritten until the person chooses.
 *
 * A page that was left can still be saving. Once a newer editor of the guide holds the copy, the old one sends nothing.
 *
 * A name has no revision. One that could not be sent at once gives way to a teammate's rename, and Undo brings it back.
 */
export abstract class DraftEditor<T extends Drafted> {
  /** Also the name of the collection in the API, with an s. */
  protected abstract readonly kind: 'guide' | 'update';

  private readonly api = inject(Api);
  private readonly toasts = inject(Toasts);
  private readonly current = inject(CurrentWorkspace);
  private readonly account = inject(AuthService).account()?.id;

  /** As the server last said it is. Its `draft` and `name` may be behind: show `draft()` and `name()`. */
  readonly item = signal<T | undefined>(undefined);
  readonly draft = signal<T['draft']>(undefined as unknown as T['draft']);
  readonly name = signal('');
  readonly draftChanged = signal(false);
  /**
   * Goes up when the draft is replaced by one that was not made here: another version loaded or restored. What a tab
   * remembers of the draft before, such as an Undo, no longer fits.
   */
  readonly draftReplaced = signal(0);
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
  private sent: T['draft'][] = [];
  /** The name that the typed one replaces. */
  private nameWas = '';
  private nameSent: string[] = [];
  /** The name did not get through at once: a teammate may have renamed the guide since. */
  private nameLate = false;
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private closed = false;
  private discarded = false;
  /** What this editor last kept in the browser. */
  private kept: string | null = null;
  /** The browser refused to keep a copy. */
  readonly keepFailed = signal(false);

  open(guide: T): void {
    this.item.set(guide);
    this.replaceDraft(guide.draft);
    this.name.set(nameOf(guide));
    this.draftChanged.set(false);
    this.nameChanged.set(false);
    this.conflict.set('');
    this.revision = guide.revision;
    this.nameWas = nameOf(guide);
    this.nameLate = false;

    this.kept = this.read();
    const unsaved = this.kept ? (JSON.parse(this.kept) as Unsaved<T['draft']>) : undefined;
    this.sent = unsaved?.sent ?? [];
    this.nameSent = unsaved?.nameSent ?? [];
    if (unsaved?.draft && !same(unsaved.draft, guide.draft)) {
      this.draft.set(unsaved.draft);
      this.draftChanged.set(true);
      // Unless what the server has is our own save, whose answer got lost.
      if (unsaved.revision !== guide.revision && !this.wasSent(guide.draft)) {
        this.revision = unsaved.revision;
        this.conflict.set(`${guide.savedBy ?? 'Someone'} saved this ${this.kind} after you made changes that were not saved.`);
      }
    }
    if (unsaved?.name && unsaved.name.trim() !== nameOf(guide)) {
      if (unsaved.nameWas === nameOf(guide) || this.nameSent.includes(nameOf(guide))) {
        this.name.set(unsaved.name);
        this.nameChanged.set(true);
      } else {
        this.giveWay(nameOf(guide), unsaved.name);
      }
    }
    this.keep();
    void this.flush();
  }

  change(change: (draft: T['draft']) => T['draft']): void {
    this.draft.update(change);
    this.draftChanged.set(true);
    this.later();
  }

  rename(name: string): void {
    if (!this.nameChanged()) this.nameWas = nameOf(this.item()!);
    this.name.set(name);
    this.nameChanged.set(this.differs(name));
    this.later();
  }

  /** A name cannot be empty: the last saved one comes back. */
  endRename(): void {
    if (!this.name().trim()) this.name.set(nameOf(this.item()!));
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
  apply(answer: T): void {
    const known = this.item();
    // It was on its way while a newer draft was saved: of the draft and its name, it says nothing new.
    const guide =
      known && answer.revision < known.revision
        ? ({ ...answer, name: known.name, draft: known.draft, revision: known.revision, savedAt: known.savedAt, savedBy: known.savedBy, hasUnpublishedChanges: known.hasUnpublishedChanges } as T)
        : answer;
    const draftWas = known?.draft;
    this.show(guide);
    // Nobody else saved in between.
    if (guide.revision === this.revision && !this.draftChanged() && !same(draftWas, guide.draft) && !same(this.draft(), guide.draft)) this.replaceDraft(guide.draft);
  }

  /** Shows a teammate's newer draft that came with an answer, unless something here is not saved yet. */
  catchUp(guide: T): void {
    if (guide.revision <= this.revision || this.state() !== 'saved') return;
    this.take(guide);
    this.toasts.show(`${guide.savedBy ?? 'Someone'} changed this ${this.kind}. You now see the latest version.`);
  }

  /**
   * Copies an old version into the draft. Gives the draft it replaced, `unchanged` when the draft already was like that
   * version, as after a second click, or nothing when it did not work.
   */
  async restore(version: number): Promise<T['draft'] | 'unchanged' | undefined> {
    if (!(await this.flush())) {
      this.toasts.show('Your changes are not saved yet. Try again in a moment.');
      return;
    }
    const before = this.draft();
    let replaced: T['draft'] | 'unchanged' | undefined;
    // Counts as a save under way: what is typed meanwhile is sent after it, not beside it.
    this.running = this.api
      .post<T>(this.path(`/versions/${version}/restore`), { revision: this.revision }, LIMIT)
      .then((guide) => {
        if (this.draft() === before) {
          replaced = same(before, guide.draft) ? 'unchanged' : before;
          this.take(guide);
          return;
        }
        // Typed on meanwhile: that stays, and is saved over the restored version.
        this.revision = guide.revision;
        this.sent = [];
        this.apply(guide);
        this.keep();
        void this.current.waiting.reload();
        this.toasts.show(`You changed the ${this.kind} while version ${version} was being restored, so your changes were kept. Restore it again to use that version.`);
      })
      .catch((error: unknown) => {
        if (error instanceof ApiFailure && error.code === 'conflict') this.conflict.set(whoSaved(error));
        else this.toasts.show(failureMessage(error));
      })
      .finally(() => (this.running = undefined));
    await this.running;
    return replaced;
  }

  /** After a conflict: saves this version over the teammate's. */
  async keepMine(): Promise<void> {
    try {
      const latest = await this.api.get<T>(this.path());
      this.revision = latest.revision;
      this.show(latest);
      this.conflict.set('');
      this.sent = [];
      // The person chose their own version, the name included.
      this.nameWas = nameOf(latest);
      await this.flush();
    } catch (error) {
      this.toasts.show(failureMessage(error));
    }
  }

  /** After a conflict: shows the teammate's version. Undo brings this one back. */
  async takeTheirs(): Promise<void> {
    try {
      const latest = await this.api.get<T>(this.path());
      // Another click was quicker.
      if (!this.conflict()) return;
      // Read after the answer: typing can go on while it is on its way.
      const mine = this.draftChanged() ? this.draft() : undefined;
      // Their new name belongs to their version. A name that only this person changed is still saved.
      const myName = this.nameChanged() && nameOf(latest) !== this.nameWas ? this.name() : undefined;
      if (myName) this.nameChanged.set(false);
      this.take(latest);
      this.conflict.set('');
      this.keep();
      const undo = () => {
        if (mine) this.change(() => mine);
        if (myName) this.rename(myName);
      };
      this.toasts.show('You now see their version', mine || myName ? undo : undefined);
      void this.flush();
    } catch (error) {
      this.toasts.show(failureMessage(error));
    }
  }

  /** When the page is left. What is not saved stays in the browser for the next time, if the browser takes it. */
  async close(): Promise<void> {
    // At once: while this saves, a newer editor of the same guide can be open.
    this.closed = true;
    if (this.discarded) return;
    const saved = await this.flush();
    clearTimeout(this.timer);
    if (!saved && !this.leftBehind()) this.toasts.show(this.keepFailed() ? 'Your last changes were not saved.' : 'Not saved yet. Your changes are kept in this browser.');
  }

  /** The guide was deleted: nothing of it is sent or kept any more. */
  discard(): void {
    this.discarded = true;
    clearTimeout(this.timer);
    this.draftChanged.set(false);
    this.nameChanged.set(false);
    this.conflict.set('');
    this.problem.set('');
    forgetUnsaved(this.account, this.item()!.id);
  }

  private later(): void {
    this.keep();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_AFTER_MS);
  }

  /** What the server says, and with it the name, unless this person changed it. */
  private show(guide: T): void {
    this.item.set(guide);
    // An emptied field stays empty while the person is at it: leaving it brings the name back.
    if (!this.nameChanged() && this.name().trim()) this.name.set(nameOf(guide));
  }

  /** Shows the server's draft in place of this one. */
  private take(guide: T): void {
    this.revision = guide.revision;
    this.replaceDraft(guide.draft);
    this.draftChanged.set(false);
    this.sent = [];
    this.problem.set('');
    this.apply(guide);
    void this.current.waiting.reload();
  }

  private replaceDraft(draft: T['draft']): void {
    this.draft.set(draft);
    this.draftReplaced.update((times) => times + 1);
  }

  /** A closed editor whose copy a newer one of the same guide has taken over, or already saved. */
  private leftBehind(): boolean {
    return this.closed && this.read() !== this.kept;
  }

  private async save(): Promise<void> {
    if (this.discarded || this.leftBehind()) return;
    this.saving.set(true);
    try {
      if (this.nameChanged()) await this.saveName();
      if (this.draftChanged() && !this.leftBehind()) await this.saveDraft(this.draft());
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

  private async saveName(): Promise<void> {
    if (this.nameLate) {
      const latest = await this.api.get<T>(this.path(), LIMIT);
      if (this.leftBehind()) return;
      const theirs = nameOf(latest) !== this.nameWas && nameOf(latest) !== this.name().trim() && !this.nameSent.includes(nameOf(latest));
      if (theirs && this.nameChanged()) {
        const mine = this.name();
        this.nameChanged.set(false);
        this.nameSent = [];
        this.nameLate = false;
        this.apply(latest);
        this.keep();
        this.giveWay(nameOf(latest), mine);
        return;
      }
    }
    const name = this.name().trim();
    // Written down before it goes out: the page can be gone before the answer comes.
    const sentBefore = this.nameSent;
    this.nameSent = remember(sentBefore, name);
    this.keep();
    let guide: T;
    try {
      guide = await this.api.patch<T>(this.path(), { name }, LIMIT);
    } catch (error) {
      this.nameLate = true;
      // Refused: the server does not have it.
      if (!unanswered(error)) {
        this.nameSent = sentBefore;
        this.keep();
      }
      throw error;
    }
    this.nameLate = false;
    this.nameSent = [];
    this.nameWas = nameOf(guide);
    this.item.set(guide);
    // Typed on, maybe back to the old name.
    this.nameChanged.set(this.differs(this.name()));
    this.keep();
  }

  private async saveDraft(draft: T['draft']): Promise<void> {
    let guide: T;
    try {
      guide = await this.putDraft(draft);
    } catch (error) {
      if (!(error instanceof ApiFailure && error.code === 'conflict')) throw error;
      // It can be our own save: the server got it, and the answer got lost with the network.
      guide = await this.api.get<T>(this.path(), LIMIT);
      if (this.leftBehind()) return;
      if (!same(guide.draft, draft)) {
        if (!this.wasSent(guide.draft)) throw error;
        // An earlier one of ours: what was typed since goes on top.
        this.revision = guide.revision;
        guide = await this.putDraft(draft);
      }
    }
    this.sent = [];
    this.revision = guide.revision;
    this.show(guide);
    if (this.draft() === draft) this.draftChanged.set(false);
    if (guide.stage === 'published') void this.current.waiting.reload();
  }

  private async putDraft(draft: T['draft']): Promise<T> {
    // Like the name: written down before it goes out.
    const sentBefore = this.sent;
    this.sent = remember(sentBefore, draft);
    this.keep();
    try {
      return await this.api.put<T>(this.path('/draft'), { revision: this.revision, draft }, LIMIT);
    } catch (error) {
      if (!unanswered(error)) {
        this.sent = sentBefore;
        this.keep();
      }
      throw error;
    }
  }

  private wasSent(draft: T['draft']): boolean {
    return this.sent.some((sent) => same(sent, draft));
  }

  /** Whether a typed name is one to save. While a send has no answer, the old name can be one too. */
  private differs(name: string): boolean {
    return !!name.trim() && (name.trim() !== this.item()?.name || this.nameSent.length > 0);
  }

  private giveWay(theirs: string, mine: string): void {
    this.toasts.show(`A teammate renamed this guide to “${theirs}”. Undo uses your name.`, () => {
      this.rename(mine);
      void this.flush();
    });
  }

  private path(end = ''): string {
    return this.current.apiPath(`/${this.kind}s/${this.item()!.id}${end}`);
  }

  private get key(): string {
    return unsavedKey(this.account, this.item()!.id);
  }

  private read(): string | null {
    try {
      return localStorage.getItem(this.key);
    } catch {
      return null;
    }
  }

  private keep(): void {
    if (this.discarded) return;
    const unsaved: Unsaved<T['draft']> | undefined =
      this.draftChanged() || this.nameChanged()
        ? {
            revision: this.revision,
            ...(this.draftChanged() && { draft: this.draft(), sent: this.sent }),
            ...(this.nameChanged() && { name: this.name(), nameWas: this.nameWas, nameSent: this.nameSent }),
          }
        : undefined;
    try {
      if (unsaved) {
        // A closed editor must not replace what a newer one of the same guide keeps.
        if (this.leftBehind()) return;
        const copy = JSON.stringify(unsaved);
        localStorage.setItem(this.key, copy);
        this.kept = copy;
      } else if (this.kept && this.read() === this.kept) {
        localStorage.removeItem(this.key);
        this.kept = null;
      }
      this.keepFailed.set(false);
    } catch {
      this.keepFailed.set(true);
    }
  }
}

@Injectable()
export class GuideEditor extends DraftEditor<Guide> {
  protected readonly kind = 'guide';
  readonly guide = this.item;
}
