import { TestBed } from '@angular/core/testing';
import type { Guide } from '@fnara/contracts';
import { Api } from '../core/api/api';
import { ApiFailure } from '../core/api/api-failure';
import { AuthService } from '../core/auth/auth.service';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { Toasts } from '../ui/toasts/toasts';
import { GuideEditor, RETRY_AFTER_MS, SAVE_AFTER_MS } from './guide-editor';

const targeting = { pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'once', delaySeconds: 0, priority: 50 };
const draft = (title: string) => ({ targeting, content: { thankYou: title, questions: [] } }) as unknown as Guide['draft'];
const title = (value: Guide['draft']) => (value.content as { thankYou: string }).thankYou;

const fail = (code: ApiFailure['code'], message = 'No.') => new ApiFailure({ code, message, fields: [] });

/** Keeps one guide as the API does: a save names the revision it started from. */
class Server {
  guide = { id: 'g', name: 'Survey', type: 'survey', stage: 'draft', draft: draft('Thanks'), revision: 1, savedBy: 'Sam' } as unknown as Guide;
  offline = false;
  /** The next save or rename arrives, but its answer does not. */
  loseAnswer = false;

  private check(): void {
    if (this.offline) throw fail('unreachable');
  }
  private answer = () => structuredClone(this.guide);

  get = async () => (this.check(), this.answer());
  patch = async (_: string, { name }: { name: string }) => {
    this.check();
    this.guide = { ...this.guide, name };
    this.lose();
    return this.answer();
  };
  put = async (_: string, { revision, draft }: { revision: number; draft: Guide['draft'] }) => {
    this.check();
    if (revision !== this.guide.revision) throw fail('conflict', `${this.guide.savedBy} saved this guide after you opened it. Reload to get the latest version.`);
    this.teammate(draft, 'Me');
    this.lose();
    return this.answer();
  };

  private lose(): void {
    if (!this.loseAnswer) return;
    this.loseAnswer = false;
    throw fail('unreachable');
  }

  teammate(draft: Guide['draft'], savedBy = 'Kim'): void {
    this.guide = { ...this.guide, draft, savedBy, revision: this.guide.revision + 1 } as Guide;
  }
}

describe('GuideEditor', () => {
  let server: Server;

  /** Like a new page load: only what the browser and the server kept is left. */
  async function open(): Promise<GuideEditor> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        GuideEditor,
        { provide: Api, useValue: server },
        { provide: AuthService, useValue: { account: () => ({ id: 'me' }) } },
        { provide: CurrentWorkspace, useValue: { apiPath: (path: string) => path, waiting: { reload: () => true } } },
      ],
    });
    const editor = TestBed.inject(GuideEditor);
    editor.open(await server.get());
    await vi.advanceTimersByTimeAsync(0);
    return editor;
  }

  const type = (editor: GuideEditor, text: string) => editor.change(() => draft(text));

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    server = new Server();
  });
  afterEach(() => vi.useRealTimers());

  it('saves after a pause, and says so', async () => {
    const editor = await open();
    type(editor, 'Th');
    type(editor, 'Thank you');
    expect(editor.state()).toBe('unsaved');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(title(server.guide.draft)).toBe('Thank you');
    expect(server.guide.revision).toBe(2);
    expect(editor.state()).toBe('saved');
    expect(localStorage.length).toBe(0);
  });

  it('keeps what was typed without a network, also across a reload, and saves it when the server answers', async () => {
    const editor = await open();
    server.offline = true;
    type(editor, 'Typed offline');
    editor.rename('New name');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(editor.state()).toBe('unsaved');
    expect(title(editor.draft())).toBe('Typed offline');

    server.offline = false;
    server.put = async () => Promise.reject(fail('unavailable'));
    server.patch = async () => Promise.reject(fail('unavailable'));
    const again = await open();
    expect(title(again.draft())).toBe('Typed offline');
    expect(again.name()).toBe('New name');
    expect(again.state()).toBe('unsaved');

    server = Object.assign(new Server(), { guide: server.guide });
    const third = await open();
    expect(title(server.guide.draft)).toBe('Typed offline');
    expect(server.guide.name).toBe('New name');
    expect(third.state()).toBe('saved');
    expect(localStorage.length).toBe(0);
  });

  it('tries again by itself', async () => {
    const editor = await open();
    server.offline = true;
    type(editor, 'Later');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    server.offline = false;
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS);
    expect(title(server.guide.draft)).toBe('Later');
    expect(editor.state()).toBe('saved');
  });

  it('saves the old name again when it is typed back while the new one is on its way', async () => {
    const editor = await open();
    const patch = server.patch;
    server.patch = async (path, change) => {
      server.patch = patch;
      editor.rename('Survey');
      return patch(path, change);
    };
    editor.rename('Longer survey');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS * 2);
    expect(server.guide.name).toBe('Survey');
    expect(editor.state()).toBe('saved');
  });

  it('knows its own save when only the answer got lost', async () => {
    const editor = await open();
    server.loseAnswer = true;
    type(editor, 'Once');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(editor.state()).toBe('unsaved');
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS);
    expect(editor.conflict()).toBe('');
    expect(editor.state()).toBe('saved');
    expect(server.guide.revision).toBe(2);
  });

  it('does not overwrite a teammate until asked, and can keep its own version', async () => {
    const editor = await open();
    server.teammate(draft('Theirs'));
    type(editor, 'Mine');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(editor.conflict()).toBe('Kim saved this guide after you opened it.');
    type(editor, 'Mine, longer');
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS);
    expect(title(server.guide.draft)).toBe('Theirs');

    // Also after a reload.
    const again = await open();
    expect(title(again.draft())).toBe('Mine, longer');
    expect(again.conflict()).toContain('Kim saved this guide');
    await again.keepMine();
    expect(title(server.guide.draft)).toBe('Mine, longer');
    expect(again.state()).toBe('saved');
  });

  it('can take the version of the teammate, and Undo brings its own back', async () => {
    const editor = await open();
    server.teammate(draft('Theirs'));
    type(editor, 'Mine');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    await editor.takeTheirs();
    expect(title(editor.draft())).toBe('Theirs');
    expect(editor.state()).toBe('saved');
    TestBed.inject(Toasts).undo();
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(title(server.guide.draft)).toBe('Mine');
  });

  it('saves at once when the page is left', async () => {
    const editor = await open();
    type(editor, 'Quick');
    await editor.close();
    expect(title(server.guide.draft)).toBe('Quick');
  });

  it('saves a name that was typed during a conflict once their version is loaded', async () => {
    const editor = await open();
    server.teammate(draft('Theirs'));
    type(editor, 'Mine');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    editor.rename('Typed name');
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS);
    await editor.takeTheirs();
    await vi.advanceTimersByTimeAsync(0);
    expect(server.guide.name).toBe('Typed name');
    expect(title(server.guide.draft)).toBe('Theirs');
    expect(editor.state()).toBe('saved');
  });

  it('takes the name of the teammate with their version, and Undo brings its own back', async () => {
    const editor = await open();
    server.teammate(draft('Theirs'));
    server.guide.name = 'Their name';
    type(editor, 'Mine');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    editor.rename('My name');
    await editor.takeTheirs();
    expect(editor.name()).toBe('Their name');
    expect(editor.state()).toBe('saved');
    TestBed.inject(Toasts).undo();
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(server.guide.name).toBe('My name');
    expect(title(server.guide.draft)).toBe('Mine');
  });

  it('knows its own earlier save when typing went on after the answer got lost', async () => {
    const editor = await open();
    server.loseAnswer = true;
    type(editor, 'Once');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    server.offline = true;
    type(editor, 'Once more');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    server.offline = false;
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS);
    expect(editor.conflict()).toBe('');
    expect(title(server.guide.draft)).toBe('Once more');
    expect(editor.state()).toBe('saved');
  });

  it('knows its own earlier save also after a reload', async () => {
    const editor = await open();
    server.loseAnswer = true;
    type(editor, 'Once');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    server.offline = true;
    type(editor, 'Once more');
    server.offline = false;
    const again = await open();
    expect(again.conflict()).toBe('');
    expect(title(server.guide.draft)).toBe('Once more');
  });

  for (const reload of [false, true]) {
    it(`lets a later name of a teammate win over one typed offline, says so, and can undo${reload ? ', after a reload' : ''}`, async () => {
      let editor = await open();
      server.offline = true;
      editor.rename('Typed offline');
      await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
      server.offline = false;
      server.guide.name = 'Their name';
      if (reload) editor = await open();
      else await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS);
      expect(server.guide.name).toBe('Their name');
      expect(editor.name()).toBe('Their name');
      expect(editor.state()).toBe('saved');
      expect(TestBed.inject(Toasts).current()?.text).toContain('A teammate renamed this guide to “Their name”');
      TestBed.inject(Toasts).undo();
      await vi.advanceTimersByTimeAsync(0);
      expect(server.guide.name).toBe('Typed offline');
    });
  }

  it('does not take its own name for a teammate when only the answer got lost', async () => {
    const editor = await open();
    server.loseAnswer = true;
    editor.rename('First');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    editor.rename('Survey');
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS);
    expect(server.guide.name).toBe('Survey');
    expect(editor.state()).toBe('saved');
    expect(TestBed.inject(Toasts).current()).toBeNull();
  });
});
