import type { EventPerson } from '@fnara/contracts';
import { storage } from './storage.js';

const TIMEOUT_MS = 10_000;
/** So long after an answer, a page that did not ask anything yet still counts the API as reachable. */
const TRUST_MS = 60_000;
/** The API refuses any other hash, and with it the whole request. */
const HASH = /^[0-9a-f]{64}$/i;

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
  /** Turned away for the key or the website: everyone. Or for one known person, who lacks a good signature. */
  let refusedAll = false;
  let refusedId: string | undefined;
  /** When this page last got an answer, or 0 after a failure. Unknown until then: another page may know. */
  let answeredAt: number | undefined;
  let underWay = 0;

  function textOf({ person, ...data }: { person: EventPerson }): string {
    const sent = person.type === 'known' && !HASH.test(person.hash ?? '') ? { ...person, hash: undefined } : person;
    return JSON.stringify({ projectKey, person: sent, ...data });
  }

  function saw(answered: boolean): void {
    answeredAt = answered ? Date.now() : 0;
    if (answered) storage.set(key, `${answeredAt}`);
    else storage.remove(key);
  }

  return {
    /** The API turned this person away from this page (401 or 403). Nothing more is asked for them. */
    refuses: (person: EventPerson) => refusedAll || (person.type === 'known' && person.id === refusedId),
    /** Is a beacon likely to arrive? Not said while a request waits for its answer, which may never come. */
    get reachable() {
      if (underWay || navigator.onLine === false) return false;
      const age = Date.now() - (answeredAt ?? Number(storage.get(key)));
      // A time in the future says nothing: the clock was set back.
      return age >= 0 && age < TRUST_MS;
    },
    async post(path: string, data: { person: EventPerson }): Promise<Answer> {
      underWay++;
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
      try {
        const response = await fetch(base + path, { method: 'POST', body: textOf(data), credentials: 'omit', signal: abort.signal });
        const { status } = response;
        if (status === 401 || status === 403) {
          // A 401 is about the key. A 403 for a known person may be their signature only.
          if (status === 403 && data.person.type === 'known') refusedId = data.person.id;
          else refusedAll = true;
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
        underWay--;
      }
    },
    /** Still goes when the page goes. No answer comes back. False: the browser did not take it. */
    beacon(path: string, data: { person: EventPerson }): boolean {
      try {
        return navigator.sendBeacon(base + path, textOf(data));
      } catch {
        return false;
      }
    },
  };
}
