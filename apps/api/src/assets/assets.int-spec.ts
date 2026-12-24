import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ApiErrorBody, Picture, PictureUpload } from '@fnara/contracts';
import { SignJWT } from 'jose';
import { Client } from 'pg';
import sharp from 'sharp';
import { Database } from '../database.js';
import { loadEnv } from '../env.js';
import { Storage } from '../storage.js';
import { EXE, plain, SCRIPT_SVG, SVG } from '../testing/pictures.js';
import { startApp } from '../testing/test-app.js';
import { AssetsCleanup } from './assets-cleanup.js';

// Against the local stack (`pnpm dev:db`). Everything made here is deleted at the end.
const env = loadEnv();
if (![process.env.DATABASE_URL, env.API_DATABASE_URL, env.SUPABASE_URL].every((url) => new URL(url!).hostname === '127.0.0.1')) {
  throw new Error('These tests write to the database: they run only against the local stack');
}
const DEV_ACCOUNT = '00000000-0000-0000-0000-0000000000d1';
const project = crypto.randomUUID();
const otherProject = crypto.randomUUID();
const admin = new Client({ connectionString: process.env.DATABASE_URL });
let app: NestExpressApplication;
let call: Awaited<ReturnType<typeof startApp>>['call'];
let db: Database;
let storage: Storage;
let cleanup: AssetsCleanup;
let token: string;

beforeAll(async () => {
  await admin.connect();
  await admin.query(`insert into projects (id, name) values ($1, 'pictures'), ($2, 'pictures')`, [project, otherProject]);
  await admin.query(`insert into memberships values ($1, $3, 'editor'), ($2, $3, 'owner')`, [project, otherProject, DEV_ACCOUNT]);
  token = await new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(`${env.SUPABASE_URL}/auth/v1`)
    .setAudience('authenticated')
    .setSubject(DEV_ACCOUNT)
    .setExpirationTime('10m')
    .sign(new TextEncoder().encode(env.SUPABASE_JWT_SECRET));
  ({ app, call } = await startApp(env));
  [db, storage, cleanup] = [app.get(Database), app.get(Storage), app.get(AssetsCleanup)];
});
afterAll(async () => {
  await admin.query('delete from projects where id in ($1, $2)', [project, otherProject]);
  await cleanup?.run();
  await app?.close();
  await admin.end();
});

const post = (path: string, body?: unknown, projectId = project) =>
  call(`/v1/projects/${projectId}/assets${path}`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
  });
const start = async (type = 'image/png', size = 1000) => (await (await post('', { type, size })).json()) as PictureUpload;
const put = (url: string, file: Buffer, type = 'image/png') => fetch(url, { method: 'PUT', body: new Uint8Array(file), headers: { 'content-type': type } });
const publicFile = (key: string) => fetch(storage.publicUrl('assets', key));

async function upload(file: Buffer, type = 'image/png') {
  const { id, uploadUrl } = await start(type);
  expect((await put(uploadUrl, file, type)).status).toBe(200);
  return { id, uploadUrl, check: () => post(`/${id}/check`) };
}
async function picture(): Promise<Picture> {
  const { check } = await upload(await plain(400, 300).png().toBuffer());
  return (await (await check()).json()) as Picture;
}
async function expectRefused(response: Response, message: RegExp) {
  expect(response.status).toBe(400);
  expect((await response.json()) as ApiErrorBody).toMatchObject({ code: 'invalid_input', fields: [{ path: 'file', message: expect.stringMatching(message) as string }] });
}
const exists = async (id: string) => (await admin.query('select from assets where id = $1', [id])).rowCount === 1;
const age = (id: string, days = 8) =>
  admin.query(`update assets set last_used_at = now() - $2 * interval '1 day', created_at = now() - $2 * interval '1 day' where id = $1`, [id, days]);

const guide = (blocks: string[]) => JSON.stringify({ content: { steps: [{ blocks: blocks.map((url) => ({ type: 'image', url })) }] } });
async function addGuide(...urls: string[]): Promise<string> {
  const id = crypto.randomUUID();
  await db.query(`insert into content_items (id, project_id, kind, name, draft) values ($1, $2, 'guide', 'Guide', $3)`, [id, project, guide(urls)]);
  return id;
}
/** What publishing does. */
const publish = (id: string) =>
  db.query(
    `with v as (insert into content_versions (project_id, item_id, number, body, draft_revision)
       select project_id, id, 1 + (select count(*) from content_versions where item_id = $1), draft, draft_revision from content_items where id = $1 returning id)
     update content_items set stage = 'published', live_version_id = v.id from v where content_items.id = $1`,
    [id],
  );
const saveDraft = (id: string, ...urls: string[]) => db.query('update content_items set draft = $2 where id = $1', [id, guide(urls)]);

describe('uploading a picture', () => {
  it('gives an address only after the check, with smaller copies', async () => {
    const { id, uploadUrl, check } = await upload(await plain(2000, 1000).jpeg().toBuffer(), 'image/png');
    // Nothing is public yet, and the address for uploading does not read.
    expect((await fetch(uploadUrl)).ok).toBe(false);
    expect((await fetch(uploadUrl.replace('/upload/sign/', '/sign/'))).ok).toBe(false);
    for (const bucket of ['uploads', 'assets']) expect((await fetch(`${env.SUPABASE_URL}/storage/v1/object/public/${bucket}/${project}/${id}`)).ok).toBe(false);
    expect(await storage.list('assets', `${project}/${id}`)).toEqual([]);

    const response = await check();
    expect(response.status).toBe(200);
    const checked = (await response.json()) as Picture;
    expect(checked).toMatchObject({ id, type: 'image/jpeg', width: 2000, height: 1000 });
    expect(checked.variants.map((v) => v.width)).toEqual([320, 640, 1280]);

    const main = await fetch(checked.url);
    expect(main.headers.get('content-type')).toBe('image/jpeg');
    expect((await main.arrayBuffer()).byteLength).toBe(checked.size);
    for (const { url, width } of checked.variants) {
      expect(await sharp(await (await fetch(url)).arrayBuffer()).metadata()).toMatchObject({ format: 'webp', width });
    }
    expect(await storage.list('uploads', `${project}/${id}`)).toEqual([]);

    // Another file at the same upload address changes nothing.
    await put(uploadUrl, SCRIPT_SVG, 'image/svg+xml');
    expect(await (await check()).json()).toEqual(checked);
    expect((await fetch(checked.url)).headers.get('content-type')).toBe('image/jpeg');
  });

  // A browser asks before it uploads to another origin. Node does not, so the other tests cannot see this.
  it('lets a browser on another origin upload', async () => {
    const { uploadUrl } = await start();
    const preflight = await fetch(uploadUrl, {
      method: 'OPTIONS',
      headers: { origin: 'http://localhost:4200', 'access-control-request-method': 'PUT', 'access-control-request-headers': 'content-type' },
    });
    expect(preflight.ok).toBe(true);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('*');
    expect(preflight.headers.get('access-control-allow-methods')).toContain('PUT');
    expect(preflight.headers.get('access-control-allow-headers')).toBe('content-type');
  });

  it.each([
    ['a renamed .exe', EXE, 'image/png', /not a picture/],
    ['an SVG with a script', SCRIPT_SVG, 'image/svg+xml', /script/],
    ['an SVG with a script that says it is a PNG', SCRIPT_SVG, 'image/png', /script/],
  ])('refuses %s, and keeps nothing of it', async (_, file, type, message) => {
    const { id, check } = await upload(file, type);
    await expectRefused(await check(), message);
    expect(await exists(id)).toBe(false);
    for (const bucket of ['uploads', 'assets'] as const) expect(await storage.list(bucket, `${project}/${id}`)).toEqual([]);
    expect((await check()).status).toBe(404);
  });

  it('takes an SVG without scripts', async () => {
    const checked = (await (await (await upload(SVG, 'image/svg+xml')).check()).json()) as Picture;
    expect(checked).toMatchObject({ type: 'image/svg+xml', width: 24, height: 12, variants: [] });
    expect((await fetch(checked.url)).headers.get('content-type')).toBe('image/svg+xml');
  });

  it('refuses a wrong type or size, before and during the upload', async () => {
    expect((await post('', { type: 'application/x-msdownload', size: 10 })).status).toBe(400);
    expect((await post('', { type: 'image/png', size: 21 * 1024 * 1024 })).status).toBe(400);
    const { uploadUrl } = await start();
    expect((await put(uploadUrl, EXE, 'application/x-msdownload')).ok).toBe(false);
    expect((await put(uploadUrl, Buffer.alloc(20 * 1024 * 1024 + 1))).ok).toBe(false);
  });

  it('says that the file has not arrived', async () => {
    const { id } = await start();
    expect((await post(`/${id}/check`)).status).toBe(409);
  });

  it('keeps projects apart', async () => {
    const { id } = await upload(SVG, 'image/svg+xml');
    expect((await post(`/${id}/check`, undefined, otherProject)).status).toBe(404);
    expect(await exists(id)).toBe(true);
  });

  it('can be checked twice at once', async () => {
    const { check } = await upload(await plain(50, 50).png().toBuffer());
    const [one, two] = (await Promise.all([check(), check()].map(async (r) => (await r).json()))) as [Picture, Picture];
    expect(one.url).toContain('/picture.png');
    expect(two).toEqual(one);
  });
});

describe('clean-up', () => {
  it('never removes a picture of a live version, of history or of a published guide that was deleted', async () => {
    const [live, history, deleted] = [await picture(), await picture(), await picture()];
    const id = await addGuide(history.url);
    await publish(id);
    // A smaller copy counts too.
    await saveDraft(id, live.variants[0]!.url);
    await publish(id);
    await saveDraft(id);
    // Its address stays in the release file.
    const gone = await addGuide(deleted.url);
    await publish(gone);
    await db.query('delete from content_items where id = $1', [gone]);

    for (const { id } of [live, history, deleted]) await age(id, 1000);
    await cleanup.run();
    for (const { id, url, variants } of [live, history, deleted]) {
      expect(await exists(id)).toBe(true);
      for (const address of [url, variants[0]!.url]) expect((await fetch(address)).status).toBe(200);
    }
  });

  it('keeps the pictures of old drafts and covers, and removes one that nothing uses, with its copies', async () => {
    const [draft, cover, unused, fresh] = [await picture(), await picture(), await picture(), await picture()];
    await addGuide(draft.url);
    const update = crypto.randomUUID();
    await db.query(`insert into content_items (id, project_id, kind, name, draft) values ($1, $2, 'update', 'News', '{}')`, [update, project]);
    await db.query('insert into product_updates (id, project_id, cover_asset_id) values ($1, $2, $3)', [update, project, cover.id]);
    for (const { id } of [draft, cover, unused]) await age(id);

    await cleanup.run();
    for (const { id } of [draft, cover, fresh]) expect(await exists(id)).toBe(true);
    expect(await exists(unused.id)).toBe(false);
    expect(await storage.list('assets', `${project}/${unused.id}/`)).toEqual([]);
    expect((await publicFile(`${project}/${draft.id}/picture.png`)).status).toBe(200);
  });

  it('waits a week after a draft let a picture go', async () => {
    const { id, url } = await picture();
    const item = await addGuide(url);
    await age(id);
    await saveDraft(item);
    await cleanup.run();
    expect(await exists(id)).toBe(true);
    await age(id);
    await cleanup.run();
    expect(await exists(id)).toBe(false);
  });

  it('leaves a picture alone that a save takes back at the same moment', async () => {
    const { id, url } = await picture();
    const item = await addGuide();
    await age(id);
    let cleaning: Promise<void> | undefined;
    await db.transaction(async (tx) => {
      await tx.query('update content_items set draft = $2 where id = $1', [item, guide([url])]);
      cleaning = cleanup.run();
      // Until the clean-up waits for this save.
      await vi.waitFor(async () => {
        const { rowCount } = await admin.query(`select from pg_stat_activity where usename = 'fnara_api' and wait_event_type = 'Lock'`);
        expect(rowCount).toBeGreaterThan(0);
      }, 5000);
    });
    await cleaning;
    expect(await exists(id)).toBe(true);
    expect((await fetch(url)).status).toBe(200);
  });

  it('keeps the row when storage fails, and removes both the next time', async () => {
    const { id, url } = await picture();
    await age(id);
    const broken = vi.spyOn(storage, 'removeFolder').mockRejectedValue(new Error('storage is down'));
    await expect(cleanup.run()).rejects.toThrow('storage is down');
    broken.mockRestore();
    expect(await exists(id)).toBe(true);
    await cleanup.run();
    expect(await exists(id)).toBe(false);
    expect(await storage.list('assets', url.split('/assets/')[1])).toEqual([]);
  });

  it('goes on with the next project when one fails', async () => {
    const deleted = [crypto.randomUUID(), crypto.randomUUID()];
    await admin.query(`insert into projects (id, name) select unnest($1::uuid[]), 'pictures'`, [deleted]);
    await admin.query('delete from projects where id = any($1)', [deleted]);
    const unused = async (projectId: string) => {
      const id = crypto.randomUUID();
      await admin.query(`insert into assets (id, project_id, storage_key, mime_type, size) values ($1, $2, $3, 'image/png', 1)`, [id, projectId, `${projectId}/${id}`]);
      await age(id);
      return id;
    };
    const pictures = [await unused(project), await unused(otherProject)];
    const left = async () => ({
      deleted: (await admin.query('select from deleted_projects where id = any($1)', [deleted])).rowCount,
      pictures: (await admin.query('select from assets where id = any($1)', [pictures])).rowCount,
    });
    /** Whatever comes first fails, because the order of the projects is not fixed. */
    const failFirst = () => vi.spyOn(storage, 'removeFolder').mockRejectedValueOnce(new Error('storage is down'));

    let broken = failFirst();
    await expect(cleanup.run()).rejects.toThrow('storage is down');
    broken.mockRestore();
    expect(await left()).toEqual({ deleted: 1, pictures: 0 });
    await cleanup.run();
    expect(await left()).toEqual({ deleted: 0, pictures: 0 });

    pictures.push(await unused(project), await unused(otherProject));
    broken = failFirst();
    await expect(cleanup.run()).rejects.toThrow('storage is down');
    broken.mockRestore();
    expect(await left()).toEqual({ deleted: 0, pictures: 1 });
    await cleanup.run();
    expect(await left()).toEqual({ deleted: 0, pictures: 0 });
  });

  it('removes uploads that were never checked, after a day', async () => {
    const [old, recent] = [await upload(SVG, 'image/svg+xml'), await upload(SVG, 'image/svg+xml')];
    await age(old.id, 2);
    await admin.query(`update storage.objects set created_at = now() - interval '2 days' where name = $1`, [`${project}/${old.id}`]);
    await cleanup.run();
    expect(await exists(old.id)).toBe(false);
    expect(await storage.list('uploads', `${project}/${old.id}`)).toEqual([]);
    expect(await exists(recent.id)).toBe(true);
    expect(await storage.list('uploads', `${project}/${recent.id}`)).toHaveLength(1);
  });

  it('removes the files of a deleted project, and no others', async () => {
    const kept = await picture();
    const gone = crypto.randomUUID();
    await admin.query(`insert into projects (id, name) values ($1, 'pictures')`, [gone]);
    for (const bucket of ['uploads', 'assets'] as const) await storage.write(bucket, `${gone}/a`, SVG, 'image/svg+xml');
    await storage.write('releases', `${gone}/1.json`, Buffer.from('{}'), 'application/json');
    await db.query('delete from projects where id = $1', [gone]);
    await cleanup.run();
    for (const bucket of ['uploads', 'assets', 'releases'] as const) expect(await storage.list(bucket, gone)).toEqual([]);
    expect((await admin.query('select from deleted_projects where id = $1', [gone])).rowCount).toBe(0);
    expect((await fetch(kept.url)).status).toBe(200);
  });
});
