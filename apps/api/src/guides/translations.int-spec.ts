import type { ApiErrorBody, Guide, GuideChanges, GuideHistoryEntry, GuideTranslations, TranslatedLine, WaitingChanges } from '@fnara/contracts';
import { loadEnv } from '../env.js';
import { startWorkspace } from '../testing/workspace.js';

// Against the local stack (`pnpm dev:db`). Everything made here is deleted at the end.
let w: Awaited<ReturnType<typeof startWorkspace>>;
beforeAll(async () => (w = await startWorkspace(loadEnv())));
afterAll(() => w.stop());
beforeEach(async () => {
  await w.newProject();
  await w.admin.query(`insert into project_languages (project_id, code, direction, position) values ($1, 'ar', 'rtl', 1)`, [w.project()]);
});

type Announcement = Extract<Guide, { type: 'announcement' }>;

/** With the texts `Hello` and `Welcome aboard`. */
async function announcement() {
  const { id, revision, draft } = await w.ok<Announcement>('POST', '/guides', { type: 'announcement', name: 'Hello' });
  const save = (heading: string, revision: number) =>
    w.ok<Announcement>('PUT', `/guides/${id}/draft`, {
      revision,
      draft: { ...draft, content: { format: 'modal', size: 'medium', dismissible: true, blocks: [{ type: 'heading', id: 'head', text: heading }, { type: 'text', id: 'body', text: 'Welcome aboard' }] } },
    });
  await save('Hello', revision);
  const head = `flows.${id}.content.blocks.head.text`;
  const body = `flows.${id}.content.blocks.body.text`;
  return {
    id,
    head,
    body,
    get: () => w.ok<Announcement>('GET', `/guides/${id}`),
    write: async (heading: string) => save(heading, (await w.ok<Guide>('GET', `/guides/${id}`)).revision),
    translate: (language: string, lines: Record<string, TranslatedLine>) => w.ok<Guide>('PATCH', `/guides/${id}/translations/${language}`, { lines }),
    lines: async (language: string) => (await w.ok<GuideTranslations>('GET', `/guides/${id}/translations`)).languages.find(({ code }) => code === language)!.lines,
    changes: async () => (await w.ok<GuideChanges>('GET', `/guides/${id}/changes`)).changes,
  };
}
const waiting = async () => (await w.ok<WaitingChanges>('GET', '/changes')).count;
const hello = { text: 'Bonjour', source: 'Hello' };
const aboard = { text: 'Bienvenue à bord', source: 'Welcome aboard' };

describe('the translations of a guide', () => {
  it('are there for each other language of the workspace, and are saved line by line', async () => {
    const guide = await announcement();
    const direction = 'ltr';
    expect(await w.ok('GET', `/guides/${guide.id}/translations`)).toEqual({
      main: { code: 'en', direction },
      languages: [{ code: 'fr', direction, lines: {} }, { code: 'ar', direction: 'rtl', lines: {} }],
    });
    // Two people at the same time.
    const before = await guide.get();
    await Promise.all([guide.translate('fr', { [guide.head]: hello }), guide.translate('fr', { [guide.body]: aboard })]);
    expect(await guide.lines('fr')).toEqual({ [guide.head]: hello, [guide.body]: aboard });
    expect(await guide.lines('ar')).toEqual({});
    // Seen as saved, without a conflict for who has the draft open.
    const after = await guide.get();
    expect(after.revision).toBe(before.revision);
    expect(Date.parse(after.savedAt)).toBeGreaterThan(Date.parse(before.savedAt));
    await guide.translate('fr', { [guide.head]: { text: ' ', source: 'Hello' } });
    expect(await guide.lines('fr')).toEqual({ [guide.body]: aboard });
  });

  it('take only texts of the draft, in a language of the workspace', async () => {
    const guide = await announcement();
    const other = await announcement();
    const send = (language: string, lines: unknown) => w.send<ApiErrorBody>('PATCH', `/guides/${guide.id}/translations/${language}`, { lines });
    await guide.translate('fr', {
      [guide.head]: hello,
      [other.head]: hello,
      [`flows.${guide.id}.content.blocks.gone.text`]: hello,
      [`flows.${guide.id}.content.size`]: { text: 'large', source: 'medium' },
    });
    expect(await guide.lines('fr')).toEqual({ [guide.head]: hello });
    expect(await other.lines('fr')).toEqual({});
    for (const language of ['en', 'de']) expect(await send(language, { [guide.head]: hello })).toMatchObject({ status: 404 });
    for (const text of ['a\0b', 'a'.repeat(4001), 5]) expect(await send('fr', { [guide.head]: { text, source: 'Hello' } })).toMatchObject({ status: 400 });
  });

  it('cannot be reached from another workspace', async () => {
    const guide = await announcement();
    await w.newProject();
    expect(await w.send('GET', `/guides/${guide.id}/translations`)).toMatchObject({ status: 404 });
    expect(await w.send('PATCH', `/guides/${guide.id}/translations/fr`, { lines: { [guide.head]: hello } })).toMatchObject({ status: 404 });
  });

  it('keep what each line was translated from, so that only the changed one is outdated', async () => {
    const guide = await announcement();
    await guide.translate('fr', { [guide.head]: hello, [guide.body]: aboard });
    const { draft } = await guide.write('Hello again');
    const lines = await guide.lines('fr');
    expect(draft.content.blocks.map((block) => 'text' in block && lines[`flows.${guide.id}.content.blocks.${block.id}.text`]!.source === block.text)).toEqual([false, true]);
  });

  it('wait to be published like the draft does, and go live with it', async () => {
    const guide = await announcement();
    expect(await guide.translate('fr', { [guide.head]: hello })).toMatchObject({ hasUnpublishedChanges: false });
    await w.publish(guide.id);
    expect((await w.live()).languages.translations).toMatchObject([{ code: 'fr', texts: { [guide.head]: 'Bonjour' } }, { code: 'ar', texts: {} }]);
    expect([await guide.get(), await waiting(), await guide.changes()]).toMatchObject([{ hasUnpublishedChanges: false }, 0, []]);

    expect(await guide.translate('ar', { [guide.head]: { text: 'مرحبا', source: 'Hello' } })).toMatchObject({ hasUnpublishedChanges: true });
    await guide.translate('fr', { [guide.head]: { ...hello, text: 'Salut' } });
    expect([await waiting(), await guide.changes()]).toEqual([1, ['Changed the translation: Arabic, French']]);
    await w.publish(guide.id);
    expect((await w.live()).languages.translations).toMatchObject([{ texts: { [guide.head]: 'Salut' } }, { texts: { [guide.head]: 'مرحبا' } }]);
    expect(await guide.get()).toMatchObject({ hasUnpublishedChanges: false });
    const history = await w.ok<GuideHistoryEntry[]>('GET', `/guides/${guide.id}/versions`);
    expect(history.map(({ changes }) => changes)).toEqual([['Changed the translation: Arabic, French'], ['Published for the first time']]);
  });

  it('do not wait when only what they were translated from changed, or the languages of the workspace', async () => {
    const guide = await announcement();
    await guide.translate('fr', { [guide.head]: hello });
    await guide.translate('ar', { [guide.head]: { text: 'مرحبا', source: 'Hello' } });
    await w.publish(guide.id);
    expect(await guide.translate('fr', { [guide.head]: { ...hello, source: 'Hi' } })).toMatchObject({ hasUnpublishedChanges: false });
    await w.admin.query(`delete from project_languages where project_id = $1 and code = 'ar'`, [w.project()]);
    expect([await guide.get(), await waiting()]).toMatchObject([{ hasUnpublishedChanges: false }, 0]);
    // French is what the guide is written in from now on.
    await w.admin.query(`update project_languages set is_main = false where project_id = $1`, [w.project()]);
    await w.admin.query(`update project_languages set is_main = true where project_id = $1 and code = 'fr'`, [w.project()]);
    expect([await guide.get(), await waiting()]).toMatchObject([{ hasUnpublishedChanges: false }, 0]);
  });

  it('go back to what is live when the changes are discarded', async () => {
    const guide = await announcement();
    await guide.translate('fr', { [guide.head]: { ...hello, source: 'Hi' }, [guide.body]: aboard });
    await w.publish(guide.id);
    await guide.translate('fr', { [guide.body]: { ...aboard, text: 'Bienvenue' } });
    const { revision } = await guide.translate('ar', { [guide.head]: { text: 'مرحبا', source: 'Hello' } });
    expect(await w.ok('POST', `/guides/${guide.id}/discard`, { revision })).toMatchObject({ hasUnpublishedChanges: false });
    // The first one was outdated, and still is.
    expect(await guide.lines('fr')).toEqual({ [guide.head]: { ...hello, source: 'Hi' }, [guide.body]: aboard });
    expect(await guide.lines('ar')).toEqual({});
  });

  it('of a teammate are not discarded unseen', async () => {
    const guide = await announcement();
    await w.publish(guide.id);
    const seen = await guide.write('Hello again');
    await guide.translate('fr', { [guide.head]: hello });
    const discard = (savedAt: string) => w.send<ApiErrorBody>('POST', `/guides/${guide.id}/discard`, { revision: seen.revision, savedAt });
    expect(await discard(seen.savedAt)).toMatchObject({ status: 409, body: { message: expect.stringContaining('was saved after you opened it') } });
    expect(await guide.lines('fr')).toEqual({ [guide.head]: hello });
    expect(await discard((await guide.get()).savedAt)).toMatchObject({ status: 200 });
    expect(await guide.lines('fr')).toEqual({});
  });

  it('are copied with the guide', async () => {
    const guide = await announcement();
    await guide.translate('fr', { [guide.head]: hello });
    const copy = await w.ok<Guide>('POST', `/guides/${guide.id}/duplicate`);
    const { languages } = await w.ok<GuideTranslations>('GET', `/guides/${copy.id}/translations`);
    expect(languages.map(({ lines }) => lines)).toEqual([{ [`flows.${copy.id}.content.blocks.head.text`]: hello }, {}]);
    expect(await guide.lines('fr')).toEqual({ [guide.head]: hello });
  });
});
