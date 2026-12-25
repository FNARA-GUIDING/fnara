/** The session of a studio link: how it starts, goes on after a reload, and ends. See `docs/studio.md`. */
import type { StudioGuide, StudioSession, StudioStart } from '@fnara/contracts';

const TIMEOUT_MS = 10_000;
/** Waits before asking again, when something that can pass stopped an answer. */
const RETRY_MS = [1000, 2000, 4000];
/** How often to ask whether the session still holds: its person can lose access at any time. */
export const CHECK_MS = 60_000;

export type State =
  | { name: 'connecting' | 'bad_link' | 'ended' | 'unreachable' | 'not_set_up' }
  /** `endsAt` is on the clock of this browser. */
  | { name: 'active'; studio: StudioGuide; endsAt: number };

/** `dead`: the link or session does not work, and never will again. `later`: it may work next time. */
type Answer<T> = { result: 'ok'; body: T } | { result: 'dead' | 'later' };

export function createSession({ projectKey, apiUrl, token, storageKey }: StudioStart, show: (state: State) => void, leave: () => void) {
  let state: State = { name: 'connecting' };
  let session: string | undefined;
  let busy = false;
  let closed = false;

  const set = (next: State) => {
    state = next;
    if (!closed) show(state);
  };
  const keep = (value: string | undefined) => {
    session = value;
    try {
      if (value) sessionStorage.setItem(storageKey, value);
      else sessionStorage.removeItem(storageKey);
    } catch {
      // Blocked storage: the session lasts as long as this page.
    }
  };
  const stored = () => {
    try {
      return sessionStorage.getItem(storageKey) ?? undefined;
    } catch {
      return undefined;
    }
  };

  async function post<T>(path: string, data: object, keepalive = false): Promise<Answer<T>> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
      // A plain string goes as `text/plain`, which needs no preflight. Without cookies.
      const response = await fetch(`${apiUrl!.replace(/\/+$/, '')}/sdk/studio/${path}`, {
        method: 'POST',
        body: JSON.stringify({ projectKey, ...data }),
        credentials: 'omit',
        signal: abort.signal,
        keepalive,
      });
      // 400: a token or session that was cut or changed.
      if (response.status === 401 || response.status === 400) return { result: 'dead' };
      if (!response.ok) return { result: 'later' };
      return { result: 'ok', body: (response.status === 204 ? undefined : await response.json()) as T };
    } catch {
      return { result: 'later' };
    } finally {
      clearTimeout(timer);
    }
  }

  function active({ guide, slot, expiresInSeconds }: StudioGuide): void {
    set({ name: 'active', studio: { guide, slot, expiresInSeconds }, endsAt: Date.now() + expiresInSeconds * 1000 });
  }

  async function start(): Promise<void> {
    const answer = await post<StudioSession>('start', { token });
    if (closed) {
      // Closed while the answer was on its way: nobody can use this session.
      if (answer.result === 'ok') await post('end', { session: answer.body.session }, true);
    } else if (answer.result === 'ok') {
      keep(answer.body.session);
      active(answer.body);
    } else set({ name: answer.result === 'dead' ? 'bad_link' : 'unreachable' });
  }

  /** Asks for the guide of the session. It also tells whether the session still holds. */
  async function refresh(): Promise<void> {
    for (let tries = 0; ; tries++) {
      const answer = await post<StudioGuide>('guide', { session });
      // Closed, or the time ran out meanwhile.
      if (closed || !session) return;
      if (answer.result === 'ok') return active(answer.body);
      if (answer.result === 'dead') {
        keep(undefined);
        return set({ name: 'ended' });
      }
      const wait = RETRY_MS[tries];
      if (wait === undefined) return set({ name: 'unreachable' });
      await new Promise((resolve) => setTimeout(resolve, wait));
      if (closed || !session) return;
    }
  }

  /** One request at a time: a token works once. */
  async function connect(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      await (session ? refresh() : start());
    } finally {
      busy = false;
    }
  }

  return {
    /** A new link wins over the session this tab may still have. */
    open(): void | Promise<void> {
      if (token === undefined) session = stored();
      else keep(undefined);
      if (!apiUrl) return set({ name: 'not_set_up' });
      // Nothing to go on with: the session ended on another page of this tab.
      if (token === undefined && !session) return leave();
      set({ name: 'connecting' });
      return connect();
    },
    retry(): void | Promise<void> {
      if (state.name !== 'unreachable') return;
      set({ name: 'connecting' });
      return connect();
    },
    /** Now and then, and when the person comes back to the tab. */
    check(): void | Promise<void> {
      if (state.name === 'active') return connect();
    },
    /** The server ends it at the same time, so there is nothing to tell it. */
    tick(): void {
      if (state.name !== 'active' || Date.now() < state.endsAt) return;
      keep(undefined);
      set({ name: 'ended' });
    },
    /** The browser brought this page back as it was. The session may have ended on a later page. */
    restored(): void | Promise<void> {
      if (session && stored() !== session) return leave();
      return this.check();
    },
    /** Ends the session and gives the page back to its guides. */
    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      const ending = session;
      keep(undefined);
      // It outlives the page, and the page goes only when it is answered or given up.
      if (ending) await post('end', { session: ending }, true);
      leave();
    },
  };
}

export type Session = ReturnType<typeof createSession>;
