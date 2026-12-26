/** The session of a studio link: how it starts, goes on after a reload, and ends. See `docs/studio.md`. */
import type { StudioElement, StudioGuide, StudioSession, StudioStart } from '@fnara/contracts';
import { savedAt } from './draft.js';

const TIMEOUT_MS = 10_000;
/** Waits before asking again, when something that can pass stopped an answer. */
const RETRY_MS = [1000, 2000, 4000];
/** How often to ask whether the session still holds: its person can lose access at any time. */
export const CHECK_MS = 60_000;

export type State =
  /**
   * `not_ended`: the server did not hear of the end. `left`: closed, and this page is still here, because it is offline
   * or the person stayed on it. `left_older`: the same, with the session of an earlier link still to go on.
   */
  | { name: 'connecting' | 'bad_link' | 'ended' | 'unreachable' | 'not_set_up' | 'ending' | 'not_ended' | 'left' | 'left_older' }
  /** `endsAt` is on the clock of this browser. */
  | { name: 'active'; studio: StudioGuide; endsAt: number };

/** `dead`: the link or session does not work, and never will again. `later`: it may work next time. */
type Answer<T> = { result: 'ok'; body: T } | { result: 'dead' | 'later'; status?: number };

/**
 * What became of a pick. `invalid` and `conflict` are answers about it. `not_saved`: Fnara did not get it.
 * `unreachable`: it may or may not be saved. `over`: the session is over, and the state says so.
 */
export type SaveResult = 'saved' | 'invalid' | 'conflict' | 'not_saved' | 'unreachable' | 'over';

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
      const { status } = response;
      if (status === 401 || status === 400) return { result: 'dead', status };
      if (!response.ok) return { result: 'later', status };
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

  const end = (ended: string) => post('end', { session: ended }, true);
  /** Nothing from before may change what shows once the person asked to end. */
  const isOver = () => closed || !session || state.name === 'ending' || state.name === 'not_ended';

  async function start(): Promise<void> {
    const answer = await post<StudioSession>('start', { token });
    if (closed) {
      // Closed while the answer was on its way: nobody can use this session.
      if (answer.result === 'ok') await end(answer.body.session);
    } else if (answer.result === 'ok') {
      // Only now: a link that does not work leaves the session of this tab as it was.
      const older = stored();
      if (older) void end(older);
      keep(answer.body.session);
      active(answer.body);
    } else set({ name: answer.result === 'dead' ? 'bad_link' : 'unreachable' });
  }

  /** The server says that the session does not work any more. */
  function expire(): void {
    keep(undefined);
    set({ name: 'ended' });
  }

  /** Asks for the guide of the session. It also tells whether the session still holds. */
  async function refresh(): Promise<StudioGuide | undefined> {
    for (let tries = 0; ; tries++) {
      const answer = await post<StudioGuide>('guide', { session });
      if (isOver()) return;
      if (answer.result === 'ok') {
        active(answer.body);
        return answer.body;
      }
      if (answer.result === 'dead') return void expire();
      const wait = RETRY_MS[tries];
      if (wait === undefined) return void set({ name: 'unreachable' });
      await new Promise((resolve) => setTimeout(resolve, wait));
      if (isOver()) return;
    }
  }

  /** One request at a time: a token works once, and a check that waits for its answer leaves the state `active`. */
  async function connect(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      await (session ? refresh() : start());
    } finally {
      busy = false;
    }
  }

  /** Saves the pick to the draft. See `docs/studio.md` for how the answers are taken. */
  async function save(element: StudioElement): Promise<SaveResult> {
    if (state.name !== 'active') return 'over';
    const answer = await post<StudioGuide>('element', { session, element });
    if (isOver()) return 'over';
    if (answer.result === 'ok') {
      active(answer.body);
      return 'saved';
    }
    if (answer.status === 401) {
      expire();
      return 'over';
    }
    if (answer.status === 400) return 'invalid';
    if (answer.status === 409) return 'conflict';
    // The answer may have got lost on its way back, so the draft says whether it was saved.
    const guide = await refresh();
    if (!guide) return (state.name as State['name']) === 'unreachable' ? 'unreachable' : 'over';
    return savedAt(guide, element) ? 'saved' : 'not_saved';
  }

  /** Loads the page again without the studio, so it has its guides. */
  function finish(): void {
    closed = true;
    // Not the session of an earlier link, which a link that did not work left alone.
    if (session) keep(undefined);
    // Said before the page is loaded again: the website may ask "Leave site?", and the person may stay.
    show({ name: stored() ? 'left_older' : 'left' });
    // Without a connection, loading the page again would show the browser's error page.
    if (navigator.onLine) leave();
  }

  /** The session is forgotten only once the server has ended it. */
  async function tryEnd(ending: string): Promise<void> {
    set({ name: 'ending' });
    if ((await end(ending)).result === 'later') set({ name: 'not_ended' });
    else finish();
  }

  return {
    save,
    open(): void | Promise<void> {
      // With a new link, the session this tab may still have waits in storage until the link worked.
      if (token === undefined) session = stored();
      if (!apiUrl) return set({ name: 'not_set_up' });
      // Nothing to go on with: the session ended on another page of this tab.
      if (token === undefined && !session) return leave();
      set({ name: 'connecting' });
      return connect();
    },
    retry(): void | Promise<void> {
      if (state.name === 'not_ended' && session) return tryEnd(session);
      if (state.name !== 'unreachable') return;
      set({ name: 'connecting' });
      return connect();
    },
    /** Now and then, and when the person comes back to the tab. */
    check(): void | Promise<void> {
      if (state.name === 'active') return connect();
    },
    /** Once the time is up, the server says whether it really is: the clock of this computer may have jumped. */
    tick(): void | Promise<void> {
      if (state.name === 'active' && Date.now() >= state.endsAt) return connect();
    },
    /** The browser brought this page back as it was. The session may have ended on a later page. */
    restored(): void | Promise<void> {
      if (session && stored() !== session) return leave();
      return this.check();
    },
    /**
     * Ends the session and gives the page back to its guides. When the server could not be told, pressing again gives
     * the session up: it then runs out by itself.
     */
    close(): void | Promise<void> {
      if (closed || state.name === 'ending') return;
      if (session && state.name !== 'not_ended') return tryEnd(session);
      finish();
    },
  };
}
