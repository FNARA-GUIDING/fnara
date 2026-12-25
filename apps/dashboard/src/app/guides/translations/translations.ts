import { Injectable, computed, effect, inject, resource, signal, untracked } from '@angular/core';
import type { Guide, GuideTranslations, SaveTranslation, TranslatedLine, Update } from '@fnara/contracts';
import { Api } from '../../core/api/api';
import { ApiFailure, failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Toasts } from '../../ui/toasts/toasts';
import { DraftEditor, RETRY_AFTER_MS, SAVE_AFTER_MS, SAVE_TIMEOUT_MS } from '../guide-editor';

type Lines = Record<string, TranslatedLine>;

/** The API takes 100 KB at once. */
const MAX_BYTES = 80_000;

/** Lines in the order they were typed, split so that each part can be sent. */
export function inParts(lines: Lines): Lines[] {
  const parts: Lines[] = [];
  let room = 0;
  for (const [key, line] of Object.entries(lines)) {
    const bytes = new TextEncoder().encode(JSON.stringify({ [key]: line })).length;
    if (bytes > room) {
      parts.push({});
      room = MAX_BYTES;
    }
    parts.at(-1)![key] = line;
    room -= bytes;
  }
  return parts;
}

/**
 * The translations of the guide or update of a page, which provides its `DraftEditor`. They have no revision: each save holds only the lines that changed,
 * so teammates can translate at the same time. For the same line, the last save wins.
 */
@Injectable()
export class Translations {
  private readonly api = inject(Api);
  private readonly toasts = inject(Toasts);
  private readonly current = inject(CurrentWorkspace);
  private readonly editor = inject<DraftEditor<Guide | Update>>(DraftEditor);

  private readonly opened = signal(false);
  private readonly path = computed(() => this.current.apiPath(`/${this.editor.kind}s/${this.editor.item()!.id}/translations`));
  readonly loaded = resource({
    params: () => (this.opened() ? this.path() : undefined),
    loader: ({ params, abortSignal }) => this.api.get<GuideTranslations>(params, { signal: abortSignal }),
  });

  /** Language code to the lines that the server does not have yet. */
  private readonly unsaved = signal<Record<string, Lines>>({});
  private readonly saving = signal(false);
  /** Why the last save did not work. */
  readonly problem = signal('');
  readonly state = computed<'saved' | 'saving' | 'unsaved'>(() => {
    if (this.saving()) return 'saving';
    return Object.keys(this.unsaved()).length > 0 ? 'unsaved' : 'saved';
  });
  /** The browser never keeps a copy of these. For `canLeaveDraft`. */
  readonly keepFailed = signal(true);
  readonly main = computed(() => (this.loaded.hasValue() ? this.loaded.value().main : undefined));
  /** With what was typed. */
  readonly languages = computed(() =>
    (this.loaded.hasValue() ? this.loaded.value().languages : []).map((language) => ({ ...language, lines: { ...language.lines, ...this.unsaved()[language.code] } })),
  );

  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private closed = false;
  /** For the draft to be saved. */
  private waiting = false;

  constructor() {
    effect(() => {
      if (this.editor.state() === 'saved' && this.waiting) untracked(() => void this.flush());
    });
  }

  /** For the tab. A teammate may have translated since the last time. */
  open(): void {
    if (this.opened()) this.loaded.reload();
    this.opened.set(true);
  }

  /** After something else changed them, such as discarding the changes. */
  reload(): void {
    this.loaded.reload();
  }

  change(language: string, key: string, line: TranslatedLine): void {
    this.unsaved.update((all) => ({ ...all, [language]: { ...all[language], [key]: line } }));
    this.later(SAVE_AFTER_MS);
  }

  /** Saves what waits, now. True when the server has everything. */
  async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    while (this.running) await this.running;
    if (this.state() === 'unsaved') {
      this.running = this.save().finally(() => (this.running = undefined));
      await this.running;
    }
    return this.state() === 'saved';
  }

  /** When the page is left. */
  async close(): Promise<void> {
    this.closed = true;
    if (!(await this.flush())) this.toasts.show('Your last translations were not saved.');
  }

  /** The guide was deleted. */
  forget(): void {
    clearTimeout(this.timer);
    this.unsaved.set({});
    this.problem.set('');
  }

  private later(ms: number): void {
    clearTimeout(this.timer);
    if (!this.closed) this.timer = setTimeout(() => void this.flush(), ms);
  }

  private async save(): Promise<void> {
    this.saving.set(true);
    try {
      // The server takes only lines whose text it has. The editor says why it does not get the draft, and tries again itself.
      this.waiting = !(await this.editor.flush());
      if (this.waiting) return this.problem.set(`The ${this.editor.kind} has to be saved first.`);
      for (const [language, lines] of Object.entries(this.unsaved())) for (const some of inParts(lines)) await this.send(language, some);
      this.problem.set('');
      // Typed on while it was saving.
      if (Object.keys(this.unsaved()).length > 0) this.later(SAVE_AFTER_MS);
    } catch (error) {
      this.problem.set(failureMessage(error));
      const refused = error instanceof ApiFailure && ['invalid_input', 'forbidden', 'too_large'].includes(error.code);
      if (!refused) this.later(RETRY_AFTER_MS);
    } finally {
      this.saving.set(false);
    }
  }

  private async send(language: string, lines: Lines): Promise<void> {
    const body: SaveTranslation = { lines };
    let guide: Guide | Update;
    try {
      guide = await this.api.patch<Guide | Update>(`${this.path()}/${language}`, body, { timeout: SAVE_TIMEOUT_MS });
    } catch (error) {
      if (!(error instanceof ApiFailure && error.code === 'not_found')) throw error;
      // The language or the guide is gone, and these lines with it.
      this.drop(language, this.unsaved()[language] ?? {});
      this.toasts.show(error.message);
      this.loaded.reload();
      return;
    }
    if (this.loaded.hasValue()) {
      this.loaded.update((all) => all && { ...all, languages: all.languages.map((one) => (one.code === language ? { ...one, lines: { ...one.lines, ...lines } } : one)) });
    }
    this.drop(language, lines);
    this.editor.apply(guide);
    // Lines of texts that a teammate deleted were not taken, and those of rewritten ones are outdated.
    this.editor.catchUp(guide);
    void this.current.waiting.reload();
  }

  /** Lines that are saved. One that was typed on since then stays. */
  private drop(language: string, saved: Lines): void {
    this.unsaved.update(({ [language]: lines = {}, ...others }) => {
      const left = Object.entries(lines).filter(([key, line]) => line !== saved[key]);
      return left.length > 0 ? { ...others, [language]: Object.fromEntries(left) } : others;
    });
  }
}
