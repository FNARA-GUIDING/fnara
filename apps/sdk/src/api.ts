import { storage } from './storage.js';

const TIMEOUT_MS = 10_000;
/** So long after an answer, a page that did not ask anything yet still counts the API as reachable. */
const TRUST_MS = 60_000;

/** `invalid`: sending it again does not help. `refused`: not from this page. `later`: try again. */
export type Answer = { result: 'ok'; body: unknown } | { result: 'invalid' | 'refused' | 'later' };

export type Api = ReturnType<typeof createApi>;

/**
 * The requests to `/sdk/*`. The body is a plain string, so it goes as `text/plain`: the browser then asks no
 * permission first (CORS preflight), which `sendBeacon` could not wait for.
 */
export function createApi(apiUrl: string, projectKey: string) {
  const base = `${apiUrl.replace(/\/+$/, '')}/sdk/`;
  const key = `fnara:${projectKey}:reached`;
  let refused = false;
  /** What this page saw last. */
  let reached: boolean | undefined;
  const textOf = (data: object) => JSON.stringify({ projectKey, ...data });

  function saw(answered: boolean): void {
    reached = answered;
    if (answered) storage.set(key, `${Date.now()}`);
    else storage.remove(key);
  }

  return {
    /** The API turned this page away (401 or 403). Nothing more is asked from here. */
    get refused() {
      return refused;
    },
    get reachable() {
      return reached ?? Date.now() - Number(storage.get(key)) < TRUST_MS;
    },
    async post(path: string, data: object): Promise<Answer> {
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
      try {
        const response = await fetch(base + path, { method: 'POST', body: textOf(data), credentials: 'omit', signal: abort.signal });
        const { status } = response;
        if (status === 401 || status === 403) {
          refused = true;
          return { result: 'refused' };
        }
        if (status === 400 || status === 413) return { result: 'invalid' };
        if (!response.ok) throw new Error(`HTTP ${status}`);
        // Also fails on a page that is not the API, such as a sign-in page of a public network.
        const body: unknown = await response.json();
        saw(true);
        return { result: 'ok', body };
      } catch {
        saw(false);
        return { result: 'later' };
      } finally {
        clearTimeout(timer);
      }
    },
    /** Still goes when the page goes. No answer comes back. False: the browser did not take it. */
    beacon(path: string, data: object): boolean {
      try {
        return navigator.sendBeacon(base + path, textOf(data));
      } catch {
        return false;
      }
    },
  };
}
