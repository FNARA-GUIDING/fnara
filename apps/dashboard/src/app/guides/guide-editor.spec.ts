import { TestBed } from '@angular/core/testing';
import type { ElementTarget, Guide } from '@fnara/contracts';
import { Api } from '../core/api/api';
import { ApiFailure } from '../core/api/api-failure';
import { AuthService } from '../core/auth/auth.service';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { Toasts } from '../ui/toasts/toasts';
import { GuideEditor, RETRY_AFTER_MS, SAVE_AFTER_MS, SAVE_TIMEOUT_MS } from './guide-editor';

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
  /** The next save or rename arrives, and the request never ends. */
  hang = false;

  private check(): void {
    if (this.offline) throw fail('unreachable');
  }
  private answer = () => structuredClone(this.guide);

  get = async () => (this.check(), this.answer());
  /** Restores an old version. */
  post: (path?: string) => Promise<Guide> = async () => {
    this.teammate(draft('Old version'), 'Me');
    return this.answer();
  };
  patch = async (_: string, { name }: { name: string }) => {
    this.check();
    this.guide = { ...this.guide, name };
    await this.wait();
    this.lose();
    return this.answer();
  };
  put = async (_: string, { revision, draft }: { revision: number; draft: Guide['draft'] }) => {
    this.check();
    if (revision !== this.guide.revision) throw fail('conflict', `${this.guide.savedBy} saved this guide after you opened it. Reload to get the latest version.`);
    this.teammate(draft, 'Me');
    await this.wait();
    this.lose();
    return this.answer();
  };

  private wait(): Promise<void> | void {
    if (!this.hang) return;
    this.hang = false;
    return new Promise<void>(() => undefined);
  }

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
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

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

  it('says when the draft is replaced by one that was not made here', async () => {
    const editor = await open();
    const times = editor.draftReplaced();
    type(editor, 'Mine');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(editor.draftReplaced()).toBe(times);
    server.teammate(draft('Theirs'));
    type(editor, 'Mine again');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    await editor.takeTheirs();
    expect(editor.draftReplaced()).toBe(times + 1);
    await editor.restore(1);
    expect(editor.draftReplaced()).toBe(times + 2);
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

  it('keeps a name typed after a send that never ended, also across a reload', async () => {
    const editor = await open();
    server.hang = true;
    editor.rename('Quarterly sc');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    editor.rename('Quarterly score');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    const again = await open();
    expect(again.name()).toBe('Quarterly score');
    expect(server.guide.name).toBe('Quarterly score');
    expect(again.state()).toBe('saved');
    expect(TestBed.inject(Toasts).current()).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('keeps a draft typed after a send that never ended, without a conflict', async () => {
    const editor = await open();
    server.hang = true;
    type(editor, 'Once');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    type(editor, 'Once more');
    const again = await open();
    expect(again.conflict()).toBe('');
    expect(title(again.draft())).toBe('Once more');
    expect(title(server.guide.draft)).toBe('Once more');
    expect(again.state()).toBe('saved');
    expect(localStorage.length).toBe(0);
  });

  it('does not take what the server refused for its own save', async () => {
    const editor = await open();
    server.put = async () => Promise.reject(fail('invalid_input'));
    server.patch = async () => Promise.reject(fail('invalid_input'));
    editor.rename('Refused');
    type(editor, 'Refused');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    const kept = () => JSON.parse(localStorage.getItem('fnara.unsaved.me.g')!) as { sent: unknown[]; nameSent: unknown[] };
    expect(kept().nameSent).toEqual([]);
    // The name went first and stopped the save.
    editor.rename('Survey');
    await editor.flush();
    expect(kept().sent).toEqual([]);
  });

  it('leaves the copy of a newer editor alone when its own send ends after the page was left', async () => {
    const editor = await open();
    let drop!: () => void;
    server.put = () => new Promise((_, reject) => (drop = () => reject(fail('unreachable'))));
    type(editor, 'Old');
    void editor.close();
    await vi.advanceTimersByTimeAsync(0);
    server.offline = false;
    const newer = await open();
    type(newer, 'Newer');
    const copy = localStorage.getItem('fnara.unsaved.me.g');
    drop();
    await vi.advanceTimersByTimeAsync(0);
    expect(localStorage.getItem('fnara.unsaved.me.g')).toBe(copy);
  });

  /** The next save or rename reaches the server, and its answer waits until the test ends it. */
  function holdNext(method: 'patch' | 'put') {
    const send = server[method] as (path: string, body: unknown) => Promise<Guide>;
    let end!: (failed: boolean) => void;
    Object.assign(server, {
      [method]: (path: string, body: unknown) => {
        Object.assign(server, { [method]: send });
        const answer = send(path, body);
        return new Promise<Guide>((resolve, reject) => (end = (failed) => (failed ? reject(fail('unreachable')) : resolve(answer))));
      },
    });
    return (failed: boolean) => end(failed);
  }

  for (const failed of [false, true]) {
    const ending = failed ? 'fails' : 'succeeds';

    it(`sends nothing from a page that was left once a newer one saved, when its old rename ${ending}`, async () => {
      const editor = await open();
      const end = holdNext('patch');
      editor.rename('A');
      await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
      editor.rename('AB');
      void editor.close();
      const newer = await open();
      const toasts = TestBed.inject(Toasts);
      newer.rename('ABC');
      await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
      expect(newer.state()).toBe('saved');
      const shown = vi.spyOn(Toasts.prototype, 'show');
      end(failed);
      await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS);
      expect(server.guide.name).toBe('ABC');
      expect(shown).not.toHaveBeenCalled();
      expect(toasts.current()).toBeNull();
      expect(localStorage.length).toBe(0);
    });

    it(`sends no older draft from a page that was left once a newer one saved, when its old save ${ending}`, async () => {
      const editor = await open();
      const end = holdNext('put');
      type(editor, 'A');
      await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
      type(editor, 'AB');
      void editor.close();
      const newer = await open();
      type(newer, 'ABC');
      await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
      const revision = server.guide.revision;
      const shown = vi.spyOn(Toasts.prototype, 'show');
      end(failed);
      await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS);
      expect(title(server.guide.draft)).toBe('ABC');
      expect(server.guide.revision).toBe(revision);
      expect(shown).not.toHaveBeenCalled();
    });
  }

  it('still sends what was typed last when a page is left and nothing newer is open', async () => {
    const editor = await open();
    const end = holdNext('patch');
    editor.rename('A');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    editor.rename('AB');
    const closed = editor.close();
    end(false);
    await closed;
    expect(server.guide.name).toBe('AB');
    expect(localStorage.length).toBe(0);
  });

  it('gives every call of a save a time limit', async () => {
    const editor = await open();
    const calls = [vi.spyOn(server, 'put'), vi.spyOn(server, 'patch')];
    editor.rename('Name');
    type(editor, 'Text');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    for (const call of calls) expect((call.mock.calls[0] as unknown[])[2]).toEqual({ timeout: SAVE_TIMEOUT_MS });
  });

  it('does not say that the browser keeps changes it refused', async () => {
    const editor = await open();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    server.offline = true;
    type(editor, 'Only here');
    await editor.close();
    expect(TestBed.inject(Toasts).current()?.text).toBe('Your last changes were not saved.');
  });

  it('removes its older copy once saved, although the browser refused a later one', async () => {
    const editor = await open();
    type(editor, 'Kept');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    type(editor, 'Not kept');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(editor.state()).toBe('saved');
    expect(localStorage.length).toBe(0);
  });

  /** The next call of `method` gets its answer when the test says so. */
  function later(method: 'get' | 'post') {
    const send = server[method] as (...args: unknown[]) => Promise<Guide>;
    let answer!: () => void;
    Object.assign(server, {
      [method]: (...args: unknown[]) => {
        Object.assign(server, { [method]: send });
        return new Promise<Guide>((resolve) => (answer = () => resolve(send(...args))));
      },
    });
    return () => answer();
  }

  it('puts an old version in the draft, and gives the one it replaced', async () => {
    const editor = await open();
    const before = await editor.restore(1);
    expect(title(before as Guide['draft'])).toBe('Thanks');
    expect(title(editor.draft())).toBe('Old version');
    expect(editor.state()).toBe('saved');
  });

  it('gives an Undo for each restore that changed the draft, and none for one that did not', async () => {
    const editor = await open();
    const versions: Record<string, string> = { '/guides/g/versions/1/restore': 'First', '/guides/g/versions/2/restore': 'Second' };
    server.post = async (path) => {
      server.teammate(draft(versions[path!]!), 'Me');
      return structuredClone(server.guide);
    };
    const replaced = async (version: number) => {
      const before = await editor.restore(version);
      return typeof before === 'object' ? title(before) : before;
    };
    expect(await replaced(1)).toBe('Thanks');
    expect(await replaced(2)).toBe('First');
    expect(await replaced(2)).toBe('unchanged');
    // The same for a second click before the first answer.
    const answer = later('post');
    const first = replaced(1);
    await vi.advanceTimersByTimeAsync(0);
    const second = replaced(1);
    answer();
    expect(await Promise.all([first, second])).toEqual(['Second', 'unchanged']);
  });

  it('keeps an emptied name empty while a save ends, and brings the latest name back on leaving', async () => {
    const editor = await open();
    const put = server.put;
    let answer!: () => void;
    server.put = (path, change) => new Promise((resolve) => (answer = () => resolve(put(path, change))));
    type(editor, 'Text');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    server.guide.name = 'Their name';
    editor.rename('');
    answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(editor.name()).toBe('');
    editor.endRename();
    expect(editor.name()).toBe('Their name');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(server.guide.name).toBe('Their name');
    expect(editor.state()).toBe('saved');
  });

  it('keeps what is typed while a version is being restored', async () => {
    const editor = await open();
    const answer = later('post');
    const restored = editor.restore(1);
    await vi.advanceTimersByTimeAsync(0);
    type(editor, 'Typed meanwhile');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    answer();
    expect(await restored).toBeUndefined();
    expect(TestBed.inject(Toasts).current()?.text).toContain('your changes were kept');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(title(editor.draft())).toBe('Typed meanwhile');
    expect(title(server.guide.draft)).toBe('Typed meanwhile');
    expect(editor.conflict()).toBe('');
    expect(editor.state()).toBe('saved');
  });

  it('shows the new name of a teammate that comes with the answer to a save', async () => {
    const editor = await open();
    server.guide.name = 'Their name';
    type(editor, 'Mine');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(editor.name()).toBe('Their name');
  });

  it('shows the new name of a teammate when it keeps its own draft', async () => {
    const editor = await open();
    server.teammate(draft('Theirs'));
    server.guide.name = 'Their name';
    type(editor, 'Mine');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    const put = server.put;
    server.put = async () => Promise.reject(fail('unavailable'));
    await editor.keepMine();
    // Before any save answers.
    expect(editor.name()).toBe('Their name');
    server.put = put;
  });

  it('can bring back what was typed while their version was on its way', async () => {
    const editor = await open();
    server.teammate(draft('Theirs'));
    type(editor, 'Mine');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    const answer = later('get');
    const taken = editor.takeTheirs();
    type(editor, 'Mine, longer');
    answer();
    await taken;
    expect(title(editor.draft())).toBe('Theirs');
    TestBed.inject(Toasts).undo();
    expect(title(editor.draft())).toBe('Mine, longer');
  });

  it('takes from a late answer only what a newer save does not know better', async () => {
    const editor = await open();
    const old = await server.get();
    server.guide = { ...server.guide, stage: 'published', hasUnpublishedChanges: true };
    type(editor, 'Newer');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    editor.apply({ ...old, stage: 'paused', folderId: 'f', hasUnpublishedChanges: false } as Guide);
    expect(editor.guide()).toMatchObject({ stage: 'paused', folderId: 'f', revision: 2, hasUnpublishedChanges: true });
    expect(title(editor.guide()!.draft)).toBe('Newer');
    expect(title(editor.draft())).toBe('Newer');
  });

  it('sends and keeps nothing of a guide that was deleted', async () => {
    const editor = await open();
    server.offline = true;
    type(editor, 'Gone');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    server.offline = false;
    editor.discard();
    await editor.close();
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS);
    expect(title(server.guide.draft)).toBe('Thanks');
    expect(localStorage.length).toBe(0);
    expect(TestBed.inject(Toasts).current()).toBeNull();
  });
});

describe('GuideEditor, while the studio is open', () => {
  const element = (value: string): ElementTarget => ({ selectors: [{ kind: 'css', value }], grade: 'stable' });
  const nothing: ElementTarget = { selectors: [], grade: 'missing' };
  const starts = (at: ElementTarget, delaySeconds = 0, thankYou = 'Thanks') =>
    ({ targeting: { ...targeting, trigger: { type: 'click', element: at }, delaySeconds }, content: { thankYou, questions: [] } }) as unknown as Guide['draft'];
  const trigger = (value: Guide['draft']) => (value.targeting as { trigger: { element: ElementTarget } }).trigger.element;
  const wait = (value: Guide['draft']) => value.targeting.delaySeconds;
  let server: Server;
  let toasts: Toasts;

  async function open(watching = true): Promise<GuideEditor> {
    TestBed.configureTestingModule({
      providers: [
        GuideEditor,
        { provide: Api, useValue: server },
        { provide: AuthService, useValue: { account: () => ({ id: 'me' }) } },
        { provide: CurrentWorkspace, useValue: { apiPath: (path: string) => path, waiting: { reload: () => true } } },
      ],
    });
    toasts = TestBed.inject(Toasts);
    vi.spyOn(toasts, 'show');
    const editor = TestBed.inject(GuideEditor);
    editor.open(await server.get());
    await vi.advanceTimersByTimeAsync(0);
    if (watching) editor.watch({ kind: 'trigger' });
    return editor;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    server = new Server();
    server.guide = { ...server.guide, draft: starts(nothing) } as Guide;
  });
  afterEach(() => void vi.useRealTimers());

  it('takes the pick, and can undo it', async () => {
    const editor = await open();
    server.teammate(starts(element('#new')), 'Me');
    await editor.takePick(await server.get());
    expect(trigger(editor.draft())).toEqual(element('#new'));
    expect(editor.state()).toBe('saved');
    expect(editor.picks()).toBe(1);
    const [, undo] = vi.mocked(toasts.show).mock.lastCall!;
    undo!();
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(trigger(server.guide.draft)).toEqual(nothing);
  });

  const pick = async (editor: GuideEditor, value: string) => {
    server.teammate(starts(element(value), wait(server.guide.draft)), 'Me');
    await editor.takePick(await server.get());
  };
  const said = () => vi.mocked(toasts.show).mock.lastCall![0];

  it('takes a later pick for the same element the same way', async () => {
    const editor = await open();
    await pick(editor, '#first');
    await pick(editor, '#second');
    expect(trigger(editor.draft())).toEqual(element('#second'));
    expect(said()).toBe('Element picked again.');
    editor.change(() => starts(element('#second'), 4));
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(editor.conflict()).toBe('');
    expect(wait(server.guide.draft)).toBe(4);
  });

  it('after a pick, a teammate’s other change is not taken for one', async () => {
    const editor = await open();
    await pick(editor, '#first');
    server.teammate(starts(element('#first'), 9));
    await editor.takePick(await server.get());
    expect(editor.picks()).toBe(1);
    expect(wait(editor.draft())).toBe(0);
  });

  it('after a pick, a teammate’s rename is not taken for the same pick again', async () => {
    const editor = await open();
    await pick(editor, '#first');
    server.teammate(server.guide.draft);
    await editor.takePick(await server.get());
    expect(editor.picks()).toBe(1);
  });

  it('does not take its own save, whose answer got lost, for a pick', async () => {
    const editor = await open();
    await pick(editor, '#first');
    server.loseAnswer = true;
    editor.change(() => starts(element('#typed')));
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    await editor.takePick(await server.get());
    expect(editor.picks()).toBe(1);
  });

  it.each([
    ['typed and not saved', 0],
    ['typed and saved', SAVE_AFTER_MS],
  ])('says so when a pick replaces an element %s, and Undo brings it back', async (_, pause) => {
    const editor = await open();
    await pick(editor, '#first');
    editor.change(() => starts(element('#typed')));
    await vi.advanceTimersByTimeAsync(pause);
    // Looked for before the pick: our own save is none.
    await editor.takePick(await server.get());
    expect(trigger(editor.draft())).toEqual(element('#typed'));
    await pick(editor, '#second');
    expect(trigger(editor.draft())).toEqual(element('#second'));
    expect(said()).toContain('It replaced your change to this element.');
    vi.mocked(toasts.show).mock.lastCall![1]!();
    expect(trigger(editor.draft())).toEqual(element('#typed'));
  });

  const withTheirs = (draft: Guide['draft']) => ({ ...draft, content: { thankYou: 'Theirs', questions: [] } }) as unknown as Guide['draft'];
  /** A rename, or an action such as publish: its answer brings the server's newest draft to `guide()`. */
  const renamed = async (editor: GuideEditor) => {
    editor.rename('New name');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
  };
  const published = async (editor: GuideEditor) => editor.apply(await server.get());

  describe.each([
    ['a rename', renamed],
    ['an action', published],
  ])('after the answer to %s', (_, answer) => {
    it('asks about a teammate’s change, instead of taking it for a pick and writing over it', async () => {
      const editor = await open();
      await pick(editor, '#first');
      editor.watch({ kind: 'trigger' });
      server.teammate(withTheirs(server.guide.draft));
      await answer(editor);
      editor.change(() => starts(element('#first'), 5));
      vi.mocked(toasts.show).mockClear();
      await editor.takePick(await server.get());
      expect(editor.picks()).toBe(0);
      expect(toasts.show).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
      expect(editor.conflict()).toContain('saved this guide');
      expect(title(server.guide.draft)).toBe('Theirs');
    });

    it('still takes a second pick', async () => {
      const editor = await open();
      await pick(editor, '#first');
      server.teammate(starts(element('#second')), 'Me');
      await answer(editor);
      await editor.takePick(await server.get());
      expect(editor.picks()).toBe(2);
      expect(trigger(editor.draft())).toEqual(element('#second'));
    });
  });

  it('after its own save, a teammate’s other change is not taken for a pick', async () => {
    const editor = await open();
    editor.change(() => starts(element('#typed')));
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    server.teammate(withTheirs(server.guide.draft));
    await editor.takePick(await server.get());
    expect(editor.picks()).toBe(0);
  });

  /** A typed element reaches the server, and the answer gets lost. */
  const typedAndLost = async (editor: GuideEditor) => {
    server.loseAnswer = true;
    editor.change(() => starts(element('#typed')));
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
  };

  it('knows its save with a lost answer as the server’s draft, also when the next one does not get through', async () => {
    const editor = await open();
    await typedAndLost(editor);
    const put = server.put;
    let calls = 0;
    server.put = async (path, body) => {
      if (++calls > 1) throw fail('unreachable');
      return put(path, body);
    };
    editor.change(() => starts(element('#typed'), 5));
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    server.teammate(withTheirs(server.guide.draft));
    await editor.takePick(await server.get());
    expect(calls).toBe(2);
    expect(editor.picks()).toBe(0);
    // Nor is there anything to choose between: that comes with the next save.
    expect(editor.conflict()).toBe('');
  });

  it('does not take its own save for a pick with “Keep my changes”', async () => {
    const editor = await open();
    await typedAndLost(editor);
    const ours = server.guide.draft;
    server.teammate(withTheirs(ours));
    editor.change(() => starts(element('#newer')));
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(editor.conflict()).not.toBe('');
    // The teammate takes their change back: the server has just what we sent.
    server.teammate(ours);
    await editor.keepMine();
    expect(trigger(server.guide.draft)).toEqual(element('#newer'));
  });

  /** Waiting, with something typed that is not saved, while the pick and a teammate's change arrive. */
  const inConflict = async () => {
    const editor = await open();
    editor.change(() => starts(nothing, 5));
    server.teammate(withTheirs(starts(element('#new'))));
    await editor.takePick(await server.get());
    expect(editor.conflict()).not.toBe('');
    return editor;
  };

  it('keeps the pick with “Keep my changes”, says so, and can undo it', async () => {
    const editor = await inConflict();
    await editor.keepMine();
    expect(trigger(server.guide.draft)).toEqual(element('#new'));
    expect(wait(server.guide.draft)).toBe(5);
    expect(title(server.guide.draft)).toBe('Thanks');
    expect(editor.picks()).toBe(1);
    expect(said()).toBe('Element picked');
    vi.mocked(toasts.show).mock.lastCall![1]!();
    expect(trigger(editor.draft())).toEqual(nothing);
  });

  it('counts the pick as arrived when their version is loaded', async () => {
    const editor = await inConflict();
    await editor.takeTheirs();
    expect(editor.picks()).toBe(1);
  });

  it('does not count an element typed here as a pick when their version is loaded', async () => {
    const editor = await open();
    editor.change(() => starts(element('#typed')));
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    server.teammate(withTheirs(server.guide.draft));
    editor.change(() => starts(element('#typed'), 5));
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    await editor.takeTheirs();
    expect(editor.picks()).toBe(0);
  });

  it('takes a pick only after the save that is under way', async () => {
    const editor = await open();
    let answer!: () => void;
    const put = server.put;
    server.put = async (path, body) => {
      const saved = await put(path, body);
      await new Promise<void>((resolve) => (answer = resolve));
      return saved;
    };
    editor.change(() => starts(nothing, 5));
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    server.teammate(starts(element('#new'), 5), 'Me');
    const taken = editor.takePick(await server.get());
    await vi.advanceTimersByTimeAsync(0);
    expect(editor.picks()).toBe(0);
    answer();
    await taken;
    server.put = put;
    editor.change(() => starts(element('#new'), 6));
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(editor.conflict()).toBe('');
    expect(wait(server.guide.draft)).toBe(6);
  });

  it('takes a pick on top of its own save, whose answer got lost', async () => {
    const editor = await open();
    server.loseAnswer = true;
    editor.change(() => starts(nothing, 5));
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    server.teammate(starts(element('#new'), 5), 'Me');
    await editor.takePick(await server.get());
    expect(editor.conflict()).toBe('');
    expect(editor.picks()).toBe(1);
    expect(trigger(editor.draft())).toEqual(element('#new'));
  });

  /**
   * The orders in which a pick, this person, a teammate and the network can meet. One word is one thing that happens.
   * At the end the server must have what is listed, and only the picks listed may have been announced.
   */
  describe('in every order', () => {
    const TYPED = 'It replaced your change to this element.';
    const studio = (value: string) => {
      const draft = structuredClone(server.guide.draft) as unknown as { targeting: { trigger: { element: ElementTarget } } };
      draft.targeting.trigger.element = element(value);
      server.teammate(draft as unknown as Guide['draft'], 'Me');
    };
    let editor: GuideEditor;
    let lastUndo: (() => void) | undefined;
    const act = async (step: string) => {
      const [what, value = ''] = step.split(':') as [string, string?];
      const steps: Record<string, () => unknown> = {
        pick: () => studio(value),
        team: () => server.teammate(withTheirs(server.guide.draft)),
        delay: () => editor.change((draft) => ({ ...draft, targeting: { ...draft.targeting, delaySeconds: Number(value) } })),
        type: () => editor.change((draft) => ({ ...draft, targeting: { ...draft.targeting, trigger: { type: 'click', element: element(value) } } }) as Guide['draft']),
        save: () => vi.advanceTimersByTimeAsync(SAVE_AFTER_MS),
        lose: () => (server.loseAnswer = true),
        look: async () => editor.takePick(await server.get()),
        rename: async () => {
          editor.rename('New name');
          await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
        },
        action: async () => editor.apply(await server.get()),
        undo: () => lastUndo!(),
        stop: () => editor.watch(null),
        keep: () => editor.keepMine(),
        theirs: () => editor.takeTheirs(),
        reload: async () => {
          vi.clearAllTimers();
          TestBed.resetTestingModule();
          editor = await open(false);
        },
      };
      await steps[what]!();
    };

    interface End {
      element: string;
      delay?: number;
      title?: string;
      said?: string[];
    }
    const picked = 'Element picked';
    it.each<[string, string, End]>([
      ['', 'pick:#p look', { element: '#p', said: [picked] }],
      ['', 'pick:#p look pick:#q look', { element: '#q', said: [picked, 'Element picked again.'] }],
      ['', 'pick:#p rename look', { element: '#p', said: [picked] }],
      ['', 'pick:#p action look', { element: '#p', said: [picked] }],
      ['', 'pick:#p look undo save look', { element: '', said: [picked] }],
      ['', 'pick:#p delay:5 save', { element: '#p', delay: 5, said: [picked] }],
      ['', 'delay:5 lose save pick:#p look', { element: '#p', delay: 5, said: [picked] }],
      ['', 'type:#t save look pick:#p look', { element: '#p', said: [TYPED] }],
      ['', 'pick:#p type:#t save', { element: '#p', said: [TYPED] }],
      ['', 'type:#t lose save pick:#p look', { element: '#p', said: [TYPED] }],
      ['', 'team look', { element: '', title: 'Theirs' }],
      ['#old', 'delay:5 lose save look', { element: '#old', delay: 5 }],
      ['#old', 'delay:5 lose save type:#t save look', { element: '#t', delay: 5 }],
      ['', 'type:#a lose save team type:#ab save keep', { element: '#ab' }],
      ['', 'type:#a lose save team type:#ab look save keep', { element: '#ab' }],
      ['#old', 'type:#a lose save team type:#ab save theirs', { element: '#a', title: 'Theirs' }],
      ['', 'delay:5 team pick:#p look keep', { element: '#p', delay: 5, said: [picked] }],
      ['', 'delay:5 team pick:#p save keep', { element: '#p', delay: 5, said: [picked] }],
      ['', 'delay:5 team pick:#p look stop keep', { element: '#p', delay: 5, said: [picked] }],
      ['', 'delay:5 pick:#p team stop save keep', { element: '#p', delay: 5, said: [picked] }],
      ['', 'pick:#p stop delay:5 save keep', { element: '#p', delay: 5, said: [picked] }],
      ['#old', 'delay:5 team pick:#p look reload keep', { element: '#p', delay: 5, said: [picked] }],
      ['', 'delay:5 team pick:#p look stop reload keep', { element: '#p', delay: 5, said: [picked] }],
      ['#old', 'delay:5 team look save reload keep', { element: '#old', delay: 5 }],
      ['', 'delay:5 team pick:#p look theirs', { element: '#p', title: 'Theirs' }],
      ['', 'delay:5 team pick:#p look stop theirs', { element: '#p', title: 'Theirs' }],
      ['', 'pick:#p look delay:5 team save keep', { element: '#p', delay: 5, said: [picked] }],
      ['', 'pick:#p look undo team save keep', { element: '', said: [picked] }],
      ['#old', 'stop delay:5 team save keep', { element: '#old', delay: 5 }],
    ])('from “%s”: %s', async (start, order, end) => {
      if (start) server.guide = { ...server.guide, draft: starts(element(start)) } as Guide;
      editor = await open();
      const announced: string[] = [];
      for (const step of order.split(' ')) {
        await act(step);
        const said = vi.mocked(toasts.show).mock.calls.map(([text]) => text).filter((text) => text.startsWith('Element picked'));
        announced.push(...said.map((text) => (text.includes(TYPED) ? TYPED : text)));
        if (said.length) lastUndo = vi.mocked(toasts.show).mock.lastCall![1];
        vi.mocked(toasts.show).mockClear();
      }
      await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS);
      expect(editor.conflict()).toBe('');
      expect(trigger(server.guide.draft)).toEqual(end.element ? element(end.element) : nothing);
      expect(wait(server.guide.draft)).toBe(end.delay ?? 0);
      expect(title(server.guide.draft)).toBe(end.title ?? 'Thanks');
      expect(announced).toEqual(end.said ?? []);
    });
  });

  it('goes on waiting when the newer draft holds no pick', async () => {
    const editor = await open();
    server.teammate(starts(nothing, 9));
    await editor.takePick(await server.get());
    expect(wait(editor.draft())).toBe(0);
    expect(editor.awaited()).toEqual({ kind: 'trigger' });
  });

  it('keeps what was typed and not saved yet', async () => {
    const editor = await open();
    editor.change(() => starts(nothing, 5));
    server.teammate(starts(element('#new')), 'Me');
    await editor.takePick(await server.get());
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(trigger(server.guide.draft)).toEqual(element('#new'));
    expect(wait(server.guide.draft)).toBe(5);
    expect(editor.conflict()).toBe('');
  });

  it('takes a pick that a save on its way runs into', async () => {
    const editor = await open();
    server.teammate(starts(element('#new')), 'Me');
    // Nobody looked for the pick yet, so this save still builds on the draft without it.
    editor.change(() => starts(nothing, 5));
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(editor.conflict()).toBe('');
    expect(trigger(server.guide.draft)).toEqual(element('#new'));
    expect(wait(server.guide.draft)).toBe(5);
    expect(editor.state()).toBe('saved');
  });

  it('asks the person when a teammate changed something else and there are changes here', async () => {
    const editor = await open();
    editor.change(() => starts(nothing, 5));
    server.teammate(starts(element('#new'), 0, 'Theirs'));
    await editor.takePick(await server.get());
    expect(editor.conflict()).toContain('Kim saved this guide');
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(wait(editor.draft())).toBe(5);
    expect(server.guide.draft).toEqual(starts(element('#new'), 0, 'Theirs'));
  });

  it('shows a teammate’s change with the pick when nothing here is unsaved', async () => {
    const editor = await open();
    server.teammate(starts(element('#new'), 0, 'Theirs'));
    await editor.takePick(await server.get());
    expect(title(editor.draft())).toBe('Theirs');
    expect(editor.conflict()).toBe('');
    expect(editor.state()).toBe('saved');
  });
});
