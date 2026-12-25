import type { EventPerson } from '@fnara/contracts';

const TIMEOUT_MS = 10_000;
/** A browser takes about 64 KB of requests that outlive their page, all that are under way together. */
const MAX_KEPT_ALIVE = 64_000;
/** The API refuses any other hash, and with it the whole request. */
const HASH = /^[0-9a-f]{64}$/i;

/** `invalid`: sending it again does not help. `refused`: not from this page. `later`: try again. */
export type Answer = { result: 'ok'; body: unknown } | { result: 'invalid' | 'refused' | 'later' };

export type Api = ReturnType<typeof createApi>;

type Data = { person: EventPerson };

/** A known person with another hash is asked about again: it may be the signature that was missing. */
const signatureOf = (person: EventPerson) => (person.type === 'known' ? JSON.stringify([person.id, person.hash]) : '');

/**
 * The requests to `/sdk/*`. The body is a plain string, so it goes as `text/plain`: the browser then asks no
 * permission first (CORS preflight), which a page that goes could not wait for.
 */
export function createApi(apiUrl: string, projectKey: string) {
  const base = `${apiUrl.replace(/\/+$/, '')}/sdk/`;
  /** Turned away for the key or the website: everyone. */
  let refusedAll = false;
  /** Known people without a good signature, by `signatureOf`. */
  const refused = new Set<string>();
  let keptAlive = 0;

  function textOf({ person, ...data }: Data): string {
    const sent = person.type === 'known' && !HASH.test(person.hash ?? '') ? { ...person, hash: undefined } : person;
    return JSON.stringify({ projectKey, person: sent, ...data });
  }

  async function request(path: string, person: EventPerson, body: string, init: RequestInit): Promise<Answer> {
    try {
      // Without cookies, and in `cors` mode: the browser then names the website in `Origin`, whatever its referrer policy.
      const response = await fetch(base + path, { method: 'POST', body, credentials: 'omit', ...init });
      const { status } = response;
      if (status === 401 || status === 403) {
        // A 401 is about the key. A 403 for a known person may be their signature only.
        if (status === 403 && person.type === 'known') refused.add(signatureOf(person));
        else refusedAll = true;
        return { result: 'refused' };
      }
      if (status === 400 || status === 413) return { result: 'invalid' };
      if (!response.ok) throw new Error(`HTTP ${status}`);
      // Also fails on a page that is not the API, such as a sign-in page of a public network.
      return { result: 'ok', body: status === 204 ? undefined : await response.json() };
    } catch {
      return { result: 'later' };
    }
  }

  return {
    /** The API turned this person away from this page (401 or 403). Nothing more is asked for them. */
    refuses: (person: EventPerson) => refusedAll || refused.has(signatureOf(person)),
    async post(path: string, data: Data): Promise<Answer> {
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
      try {
        return await request(path, data.person, textOf(data), { signal: abort.signal });
      } finally {
        clearTimeout(timer);
      }
    },
    /**
     * For a page that goes. The answer comes only if the page is still there then. `unanswered`: the browser only
     * has `sendBeacon`, which tells nothing. Undefined: it did not take it.
     */
    leave(path: string, data: Data): Promise<Answer> | 'unanswered' | undefined {
      const body = textOf(data);
      try {
        // Not `sendBeacon` where it can be helped: its `Origin` is `null` under a strict referrer policy, and the API
        // refuses that.
        if (!('keepalive' in Request.prototype)) return navigator.sendBeacon(base + path, body) ? 'unanswered' : undefined;
      } catch {
        return undefined;
      }
      const bytes = new TextEncoder().encode(body).length;
      if (keptAlive + bytes > MAX_KEPT_ALIVE) return undefined;
      keptAlive += bytes;
      return request(path, data.person, body, { keepalive: true }).finally(() => (keptAlive -= bytes));
    },
  };
}
