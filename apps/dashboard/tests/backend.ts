import { textsOf } from '@fnara/contracts/schemas';
import type { Page, Route } from '@playwright/test';

export const user = { id: '00000000-0000-0000-0000-0000000000d1', aud: 'authenticated', email: 'lina@tidemark.example', app_metadata: {}, user_metadata: { name: 'Lina Haddad' } };
export const tidemark = { id: '00000000-0000-0000-0000-000000000001', name: 'Tidemark', role: 'owner', website: 'https://app.tidemark.example', guides: 8 };
export const staging = { id: '00000000-0000-0000-0000-000000000002', name: 'Tidemark staging', role: 'editor', website: 'https://staging.tidemark.example', guides: 1 };

const HOUR = 3_600_000;
const targeting = { pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'once', delaySeconds: 0, priority: 50 };

export const folder = { id: '00000000-0000-0000-0000-0000000000f1', name: 'First week' };

export function guide(number: number, name: string, type: string, more: Record<string, unknown> = {}) {
  return {
    id: `00000000-0000-0000-0000-0000000000a${number}`,
    name,
    type,
    stage: 'published',
    folderId: null as string | null,
    hasUnpublishedChanges: false,
    createdAt: new Date(Date.now() - 100 * HOUR).toISOString(),
    savedAt: new Date(Date.now() - 2 * HOUR).toISOString(),
    savedBy: 'Lina Haddad',
    startsAt: null as string | null,
    seen: 0,
    completed: 0,
    hardToFind: false,
    draft: { targeting, content: { questions: [], thankYou: 'Thanks' } } as Record<string, unknown>,
    revision: 1,
    ...more,
  };
}

/** One of each kind of row. */
export const guides = () => [
  guide(1, 'Welcome to Tidemark', 'tour', { folderId: folder.id, hasUnpublishedChanges: true, seen: 1284, completed: 796, hardToFind: true }),
  guide(2, 'Get started', 'checklist', { folderId: folder.id, seen: 942, completed: 405 }),
  guide(3, 'Quarterly NPS', 'survey', { stage: 'paused', seen: 2210, completed: 1016 }),
  guide(4, 'Help center', 'resource_center', { seen: 3105 }),
  guide(5, 'Summer season pricing', 'announcement', { startsAt: '2099-06-01T00:00:00Z' }),
  guide(6, 'Calendar tips', 'hotspot', { stage: 'draft' }),
  guide(7, 'Last winter', 'announcement', { stage: 'archived' }),
];

/** Answer of `GET …/overview`. `last` has who saw and who completed a guide on the last days, today at the end. */
export function overview(days: number, more: Record<string, unknown> = {}, last: [reached: number, completed: number][] = []) {
  const nobody = { now: 0, before: 0 };
  const perDay = Array.from({ length: days }, (_, i) => {
    const [reached, completed] = last[i - days + last.length] ?? [0, 0];
    return { day: new Date(Date.now() - (days - 1 - i) * 24 * HOUR).toISOString().slice(0, 10), reached, completed };
  });
  return { days, active: nobody, reached: nobody, completed: nobody, perDay, needsLook: [], ...more };
}

const inAnHour = () => Math.floor(Date.now() / 1000) + 3600;
const session = () => ({ access_token: 'a.e30.c', token_type: 'bearer', expires_in: 3600, expires_at: inAnHour(), refresh_token: 'r', user });

/** Stands in for Supabase and the API. Change its fields while a test runs. */
export class Backend {
  workspaces = [tidemark];
  waiting = 0;
  /** The API answers 401 to everything. */
  signedOut = false;
  /** The API cannot be reached. */
  down = false;
  /** A save or rename is applied, and its answer never comes. */
  silent = false;
  found: Record<string, unknown[]> = {};
  guides: ReturnType<typeof guide>[] = [];
  folders = [folder];
  /** Besides English. */
  languages: { code: string; direction: 'ltr' | 'rtl' }[] = [];
  /** Language code to the translated lines of all guides. */
  translations: Record<string, Record<string, { text: string; source: string }>> = {};
  /** `GET /v1/projects`, for example. */
  readonly calls: string[] = [];

  async answer(page: Page): Promise<this> {
    await page.route('**/auth/v1/token*', (route) => route.fulfill({ json: session() }));
    await page.route('**/auth/v1/logout*', (route) => route.fulfill({ status: 204 }));
    await page.route('http://localhost:3000/v1/**', (route) => this.api(route));
    return this;
  }

  /** Starts with somebody signed in. */
  async signIn(page: Page): Promise<this> {
    // Once: signing out has to last.
    await page.addInitScript((stored) => {
      if (sessionStorage.getItem('signed-in')) return;
      sessionStorage.setItem('signed-in', 'yes');
      localStorage.setItem('sb-127-auth-token', stored);
    }, JSON.stringify(session()));
    return this.answer(page);
  }

  private async api(route: Route): Promise<void> {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    this.calls.push(`${request.method()} ${pathname}`);
    if (this.down) return route.abort();
    const fail = (status: number, code: string) => route.fulfill({ status, json: { code, message: 'No.', fields: [], requestId: 'r' } });
    if (this.signedOut) return fail(401, 'unauthorized');

    if (pathname === '/v1/projects' && request.method() === 'POST') {
      const { name, website } = request.postDataJSON();
      if (website === 'https://refused.example') {
        return route.fulfill({ status: 400, json: { code: 'invalid_request', message: 'No.', fields: [{ path: 'website', message: 'No.' }], requestId: 'r' } });
      }
      const created = { ...tidemark, id: '00000000-0000-0000-0000-000000000009', name, website, guides: 0 };
      this.workspaces = [...this.workspaces, created];
      return route.fulfill({ status: 201, json: { id: created.id, name, role: 'owner' } });
    }
    if (pathname === '/v1/projects') return route.fulfill({ json: this.workspaces });
    if (!this.workspaces.some(({ id }) => pathname.includes(id))) return fail(404, 'not_found');
    if (pathname.endsWith('/changes') && !pathname.includes('/guides/')) return route.fulfill({ json: { count: this.waiting } });
    if (pathname.endsWith('/overview')) return route.fulfill({ json: overview(Number(searchParams.get('days'))) });
    if (pathname.endsWith('/people/search')) return route.fulfill({ json: { people: [], pageSize: 50, counts: { all: 0, new: 0, active: 0, inactive: 0 } } });
    if (pathname.endsWith('/search')) {
      this.calls.push(`search ${searchParams.get('text')}`);
      return route.fulfill({ json: { guides: [], articles: [], people: [], ...this.found } });
    }
    const [, part, id, action] = /\/(guides|folders|publish)(?:\/([^/]+))?(?:\/(.+))?$/.exec(pathname) ?? [];
    const method = request.method();
    const body = request.postData() ? request.postDataJSON() : undefined;
    if (part === 'publish') {
      const published = this.guides.filter((entry) => body.itemIds.includes(entry.id));
      if (id !== 'check') published.forEach((entry) => Object.assign(entry, { stage: 'published', hasUnpublishedChanges: false }));
      return route.fulfill({ json: { items: [], release: null } });
    }
    if (part === 'folders') {
      if (method === 'POST') {
        this.folders.push({ id: '00000000-0000-0000-0000-0000000000f2', name: body.name });
        return route.fulfill({ status: 201, json: this.folders.at(-1) });
      }
      if (method === 'PATCH') {
        this.folders = this.folders.map((entry) => (entry.id === id ? { ...entry, name: body.name } : entry));
        return route.fulfill({ json: this.folders.find((entry) => entry.id === id) });
      }
      if (method === 'DELETE') {
        this.folders = this.folders.filter((entry) => entry.id !== id);
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: this.folders });
    }
    if (part === 'guides') return this.guide(route, method, id, action, body);
    return fail(404, 'not_found');
  }

  private async guide(route: Route, method: string, id: string | undefined, action: string | undefined, body: Record<string, unknown>): Promise<void> {
    if (!id && method === 'GET') return route.fulfill({ json: this.guides });
    if (!id) {
      const created = guide(9, body['name'] as string, body['type'] as string, { stage: 'draft', folderId: body['folderId'] });
      this.guides.push(created);
      return route.fulfill({ status: 201, json: created });
    }
    const found = this.guides.find((entry) => entry.id === id);
    const fail = (status: number, code: string, message: string) => route.fulfill({ status, json: { code, message, fields: [], requestId: 'r' } });
    if (!found) return fail(404, 'not_found', 'This guide does not exist.');
    if (action === 'versions') {
      return route.fulfill({
        json: [
          { number: 2, isLive: true, publishedAt: found.savedAt, publishedBy: 'Sam', changes: ['Changed the guide: thank-you message'] },
          { number: 1, isLive: false, publishedAt: found.createdAt, publishedBy: 'Kim', changes: ['Published for the first time'] },
        ],
      });
    }
    if (action === 'changes') return route.fulfill({ json: { changes: ['Changed the guide: thank-you message'] } });
    if (action === 'draft' || action === 'versions/1/restore') {
      if (body['revision'] !== found.revision) return fail(409, 'conflict', 'Kim saved this guide after you opened it. Reload to get the latest version.');
      found.draft = (body['draft'] as Record<string, unknown>) ?? { ...found.draft, content: { questions: [], thankYou: 'The first one' } };
      found.revision++;
      found.hasUnpublishedChanges = found.stage !== 'draft';
    }
    if (action === 'translations') {
      return route.fulfill({ json: { main: { code: 'en', direction: 'ltr' }, languages: this.languages.map((language) => ({ ...language, lines: this.translations[language.code] ?? {} })) } });
    }
    if (action?.startsWith('translations/')) {
      const code = action.slice('translations/'.length);
      if (!this.languages.some((language) => language.code === code)) return fail(404, 'not_found', 'This is not a language to translate to.');
      // Like the API: only texts that the draft has.
      const known = new Set(textsOf([found], 'flows').map(([key]) => key.replace('.draft.', '.')));
      const lines = Object.entries(body['lines'] as Record<string, { text: string; source: string }>).filter(([key]) => known.has(key));
      this.translations[code] = { ...this.translations[code], ...Object.fromEntries(lines) };
      found.hasUnpublishedChanges = found.stage !== 'draft';
      found.savedAt = new Date().toISOString();
      return route.fulfill({ json: found });
    }
    if (action === 'pause') found.stage = 'paused';
    if (action === 'resume') found.stage = 'published';
    if (action === 'archive') found.stage = 'archived';
    if (action === 'unarchive') found.stage = 'paused';
    if (method === 'PATCH') Object.assign(found, body);
    if (method === 'DELETE') {
      this.guides = this.guides.filter((entry) => entry !== found);
      return route.fulfill({ status: 204 });
    }
    if (this.silent && (method === 'PATCH' || action === 'draft')) return;
    return route.fulfill({ json: found });
  }
}

export const at = (workspace: { id: string }, page = 'overview') => `/w/${workspace.id}/${page}`;
