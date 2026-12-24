import type { Page, Route } from '@playwright/test';

export const user = { id: '00000000-0000-0000-0000-0000000000d1', aud: 'authenticated', email: 'lina@tidemark.example', app_metadata: {}, user_metadata: { name: 'Lina Haddad' } };
export const tidemark = { id: '00000000-0000-0000-0000-000000000001', name: 'Tidemark', role: 'owner', website: 'https://app.tidemark.example', guides: 8 };
export const staging = { id: '00000000-0000-0000-0000-000000000002', name: 'Tidemark staging', role: 'editor', website: 'https://staging.tidemark.example', guides: 1 };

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
  found: Record<string, unknown[]> = {};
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
    if (pathname.endsWith('/changes')) return route.fulfill({ json: { count: this.waiting } });
    if (pathname.endsWith('/search')) {
      this.calls.push(`search ${searchParams.get('text')}`);
      return route.fulfill({ json: { guides: [], articles: [], people: [], ...this.found } });
    }
    return fail(404, 'not_found');
  }
}

export const at = (workspace: { id: string }, page = 'overview') => `/w/${workspace.id}/${page}`;
