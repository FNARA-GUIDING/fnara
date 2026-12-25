import type { StudioGuide } from '@fnara/contracts';
import type { Page } from '@playwright/test';

/** The studio routes of the API, faked for the tests of the studio. */

export const TOKEN = 'one-time-token-of-32-random-bytes_in-base64';
export const SESSION = 'session-secret';
export const STORAGE_KEY = 'fnara:pk_demo_local:studio';

export const STUDIO_GUIDE = {
  guide: { name: 'Welcome tour', type: 'tour', draft: { content: { steps: [{ id: 'first' }, { id: 'second' }] } } },
  slot: { kind: 'step', stepId: 'second', field: 'element' },
  expiresInSeconds: 3600,
} as unknown as StudioGuide;

/** Behaves like `/sdk/studio/*` of the API, for one link. Change its fields to make it behave otherwise. */
export async function fakeApi(page: Page, baseURL: string) {
  const api = {
    /** `never`: a website the workspace does not have. The API then answers without CORS headers. */
    website: baseURL as string | 'never',
    tokenUsed: false,
    ended: false,
    /** `end` waits for this, and fails when it says so. */
    end: undefined as Promise<'fails' | void> | undefined,
    expiresInSeconds: 3600,
    /** What `element` answers: the status, and `lost` for an answer that never arrives. */
    save: 200 as number | 'lost',
    /** `element` answers only after this. */
    hold: undefined as Promise<void> | undefined,
    /** The element the draft has for the step. */
    element: undefined as unknown,
    calls: [] as { path: string; body: Record<string, unknown> }[],
  };
  await page.route('**/sdk/studio/*', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/sdk/studio/', '');
    const body = request.postDataJSON() as Record<string, unknown>;
    api.calls.push({ path, body });
    const origin = request.headers()['origin']!;
    if (api.website === 'never') return route.fulfill({ status: 403, json: {} });
    const answer = (status: number, json?: unknown) =>
      route.fulfill({ status, headers: { 'access-control-allow-origin': origin }, ...(json !== undefined && { json }) });
    if (origin !== api.website) return answer(401, {});
    const studio = () => {
      const steps = [{ id: 'first' }, { id: 'second', element: api.element }];
      const guide = { ...STUDIO_GUIDE.guide, draft: { content: { steps } } };
      return { ...STUDIO_GUIDE, guide, expiresInSeconds: api.expiresInSeconds };
    };
    if (path === 'start') {
      if (body.token !== TOKEN || api.tokenUsed) return answer(401, {});
      api.tokenUsed = true;
      return answer(200, { session: SESSION, ...studio() });
    }
    if (path === 'end') {
      if ((await api.end) === 'fails') return answer(503, {});
      api.ended = true;
      return answer(204);
    }
    if (body.session !== SESSION || api.ended) return answer(401, {});
    if (path === 'element') {
      await api.hold;
      // Lost: it was saved, but the browser never hears of it.
      if (api.save === 200 || api.save === 'lost') api.element = body.element;
      if (api.save === 'lost') return route.abort();
      if (api.save !== 200) return answer(api.save, {});
    }
    return answer(200, studio());
  });
  return api;
}

export const studioBar = (page: Page) => page.getByRole('region', { name: 'Fnara studio' });
