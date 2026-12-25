import { Injectable, computed, inject, signal } from '@angular/core';
import type { ElementTarget, Guide, GuideStage, StudioSlot } from '@fnara/contracts';
import { Api } from '../core/api/api';
import { ApiFailure, failureMessage } from '../core/api/api-failure';
import { AuthService } from '../core/auth/auth.service';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { Toasts } from '../ui/toasts/toasts';
import { elementAt, withElement, withSlot } from './studio/slots';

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
  /** For a guide: the element the studio may have saved since `revision`, and what it was then. */
  studio?: { slot: StudioSlot; was?: ElementTarget };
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
  protected readonly toasts = inject(Toasts);
  protected readonly current = inject(CurrentWorkspace);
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
  protected revision = 0;
  /**
   * The server's draft at `revision`, so what a newer one is compared with. `item()` will not do: the answer to a rename
   * or an action can bring a teammate's newer draft there, which this one does not build on.
   */
  protected base!: T['draft'];
  protected sent: T['draft'][] = [];
  /** The name that the typed one replaces. */
  private nameWas = '';
  private nameSent: string[] = [];
  /** The name did not get through at once: a teammate may have renamed the guide since. */
  private nameLate = false;
  protected timer?: ReturnType<typeof setTimeout>;
  protected running?: Promise<void>;
  protected closed = false;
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
    this.builtOn(guide);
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
        this.restoreKept?.(unsaved, guide);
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
    if (guide.revision === this.revision && !this.draftChanged() && !same(draftWas, guide.draft) && !same(this.draft(), guide.draft)) {
      this.builtOn(guide);
      this.replaceDraft(guide.draft);
    }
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
        this.builtOn(guide);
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
      // Asked before `builtOn`, which forgets what was ours.
      const carry = this.beforeKeepMine?.(latest);
      this.builtOn(latest);
      this.show(latest);
      this.conflict.set('');
      this.sent = [];
      carry?.();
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
      // Asked before `take`, which forgets what was ours.
      const carry = this.beforeTakeTheirs?.(latest);
      // Their new name belongs to their version. A name that only this person changed is still saved.
      const myName = this.nameChanged() && nameOf(latest) !== this.nameWas ? this.name() : undefined;
      if (myName) this.nameChanged.set(false);
      this.take(latest);
      this.conflict.set('');
      this.keep();
      carry?.();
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

  protected later(): void {
    this.keep();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_AFTER_MS);
  }

  /** What the server says, and with it the name, unless this person changed it. */
  protected show(guide: T): void {
    this.item.set(guide);
    // An emptied field stays empty while the person is at it: leaving it brings the name back.
    if (!this.nameChanged() && this.name().trim()) this.name.set(nameOf(guide));
  }

  /** Shows the server's draft in place of this one. */
  protected take(guide: T): void {
    this.builtOn(guide);
    this.replaceDraft(guide.draft);
    this.draftChanged.set(false);
    this.sent = [];
    this.problem.set('');
    this.apply(guide);
    void this.current.waiting.reload();
  }

  /** The draft here is the server's of this revision, or changes made on top of it. */
  protected builtOn({ revision, draft }: T): void {
    this.revision = revision;
    this.base = draft;
  }

  /*
   * What a guide adds, whose elements the studio can save while the page is open. An update has none of these, and so
   * never waits for a pick.
   */

  /** A save ran into a newer draft that is not ours. True when the draft here now builds on it. */
  protected absorb?(latest: T): boolean;

  /** What "Keep my changes" must not write over: asked first, then done on top of the person's version. */
  protected beforeKeepMine?(latest: T): (() => void) | undefined;

  /** What to do once their version is loaded. */
  protected beforeTakeTheirs?(latest: T): (() => void) | undefined;

  /** The copy in the browser was made on an older revision than the server has. */
  protected restoreKept?(unsaved: Unsaved<T['draft']>, latest: T): void;

  /** What else to keep with a draft that the server does not have. */
  protected keptWithDraft?(): Pick<Unsaved<T['draft']>, 'studio'>;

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
        if (this.wasSent(guide.draft)) {
          // An earlier one of ours: what was typed since goes on top.
          this.builtOn(guide);
        } else {
          // The studio saved a pick while this was on its way: that stays, and the rest goes on top.
          if (!this.absorb?.(guide)) throw error;
          if (!this.draftChanged()) return;
          draft = this.draft();
        }
        guide = await this.putDraft(draft);
      }
    }
    this.sent = [];
    this.builtOn(guide);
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

  protected wasSent(draft: T['draft']): boolean {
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

  protected keep(): void {
    if (this.discarded) return;
    const unsaved: Unsaved<T['draft']> | undefined =
      this.draftChanged() || this.nameChanged()
        ? {
            revision: this.revision,
            ...(this.draftChanged() && { draft: this.draft(), sent: this.sent, ...this.keptWithDraft?.() }),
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

  /** The element that the studio may be saving, for as long as its session can last. */
  readonly awaited = signal<StudioSlot | null>(null);
  /** How many picks were taken for it. */
  readonly picks = signal(0);
  /**
   * The element that the studio may have saved since `revision`. Unlike `awaited` it outlasts the waiting: a conflict
   * can be settled after that. A new `base` then says what is ours.
   */
  private studioSlot: StudioSlot | null = null;
  /** That element as the studio or this page had it when it was last agreed on. Another one here was changed by hand. */
  private agreed?: ElementTarget;

  /** Takes the picks for this element from now on. `null` ends that. */
  watch(slot: StudioSlot | null): void {
    this.awaited.set(slot);
    if (!slot) return;
    this.studioSlot = slot;
    this.picks.set(0);
    this.agreed = elementAt(this.draft(), slot);
  }

  /** A newer answer about the guide, while the studio is open: takes the pick from it, when it has one. */
  async takePick(latest: Guide): Promise<void> {
    // Not beside a save: its answer moves what the pick is compared with.
    while (this.running) await this.running;
    if (!this.closed && !this.conflict()) this.absorb(latest);
  }

  protected override beforeKeepMine(latest: Guide): (() => void) | undefined {
    const slot = this.studioSlot;
    const element = slot ? this.newElement(latest.draft, slot) : undefined;
    const mine = this.draft();
    // A pick that the studio saved is not one of the things to write over: it goes into this version first.
    const merged = element ? withSlot(mine, slot!, latest.draft) : undefined;
    return (
      merged &&
      (() => {
        const { words, undo } = this.pickNote(slot!, mine, element!);
        this.took(element!);
        this.draft.set(merged);
        this.draftChanged.set(true);
        this.toasts.show(words, undo);
      })
    );
  }

  protected override beforeTakeTheirs(latest: Guide): (() => void) | undefined {
    // A pick that is in their version arrives with it.
    const slot = this.awaited();
    const arrived = slot ? this.newElement(latest.draft, slot) : undefined;
    return arrived && (() => this.took(arrived));
  }

  protected override restoreKept({ studio }: Unsaved<Draft>, latest: Guide): void {
    if (!studio) return;
    const { slot, was } = studio;
    this.studioSlot = slot;
    this.agreed = was;
    // All that is known of the draft at that revision.
    this.base = (was && withElement(latest.draft, slot, was)) || latest.draft;
  }

  protected override keptWithDraft(): Pick<Unsaved<Draft>, 'studio'> {
    const slot = this.studioSlot;
    return slot ? { studio: { slot, was: elementAt(this.base, slot) } } : {};
  }

  protected override builtOn(guide: Guide): void {
    super.builtOn(guide);
    if (!this.awaited()) this.studioSlot = null;
  }

  /**
   * Takes the element that the studio saved, and keeps what was typed here. True when the draft now builds on `latest`.
   * When a teammate saved something else as well and there are changes here, the person chooses, as after any save.
   */
  protected override absorb(latest: Guide): boolean {
    const slot = this.awaited();
    if (!slot || latest.revision <= this.revision) return false;
    // Before the first pick, also the same element once more: then nothing else is different.
    const again = this.picks() === 0 && same(latest.draft, this.base);
    const element = again ? elementAt(latest.draft, slot) : this.newElement(latest.draft, slot);
    const mine = this.draft();
    const merged = withSlot(mine, slot, latest.draft);
    if (!element?.selectors.length || !merged) return false;
    const { words, undo } = this.pickNote(slot, mine, element);
    const alone = this.known().some((draft) => {
      const only = withSlot(draft, slot, latest.draft);
      return !!only && same(latest.draft, only);
    });
    if (alone) {
      this.took(element);
      this.builtOn(latest);
      this.sent = [];
      this.show(latest);
      this.draft.set(merged);
      const unsaved = !same(merged, latest.draft);
      this.draftChanged.set(unsaved);
      if (unsaved) this.later();
      else this.keep();
      void this.current.waiting.reload();
      this.toasts.show(words, undo);
      return true;
    }
    if (this.draftChanged()) {
      clearTimeout(this.timer);
      this.conflict.set(`${latest.savedBy ?? 'Someone'} saved this guide while you were picking.`);
      return false;
    }
    this.took(element);
    this.take(latest);
    this.keep();
    this.toasts.show(`${words.replace(/\.?$/, '.')} You also see what else was changed meanwhile.`, undo);
    return true;
  }

  /** What the server may have had when the studio saved: what we last heard, or something we sent since. */
  private known(): Draft[] {
    return [this.base, ...this.sent];
  }

  /** The element of the slot in `latest`, when it is one that neither the server had before nor we sent. */
  private newElement(latest: Draft, slot: StudioSlot): ElementTarget | undefined {
    const element = elementAt(latest, slot);
    return element?.selectors.length && !this.known().some((draft) => same(element, elementAt(draft, slot))) ? element : undefined;
  }

  /** What to say about a pick. The newer action wins: the words say what it replaced, and Undo brings it back. */
  private pickNote(slot: StudioSlot, mine: Draft, element: ElementTarget): { words: string; undo: () => void } {
    const here = elementAt(mine, slot);
    const replaced = !same(here, this.agreed) && !same(here, element);
    return {
      words: replaced ? 'Element picked on your site. It replaced your change to this element.' : this.picks() ? 'Element picked again.' : 'Element picked',
      undo: () => this.change((draft) => withSlot(draft, slot, mine) ?? draft),
    };
  }

  private took(element: ElementTarget): void {
    this.agreed = element;
    this.picks.update((picks) => picks + 1);
  }
}
