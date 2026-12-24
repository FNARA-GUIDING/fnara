/** How long a tour that goes on waits for the page before it to let go. */
const WAIT_MS = 3000;

/** Locks of this tab that are on their way to be free. A guide that starts again at once must not find its own. */
const freeing = new Map<string, Promise<unknown>>();

/**
 * Keeps a guide out of the other tabs, with a lock that the browser frees when the tab goes. Gives the function that
 * lets go, or undefined when another tab has the guide. `patient`: the page before this one may still have it.
 */
export async function holdGuide(name: string, patient: boolean): Promise<(() => void) | undefined> {
  await freeing.get(name);
  return new Promise((resolve) => {
    const abort = new AbortController();
    const timer = patient ? setTimeout(() => abort.abort(), WAIT_MS) : undefined;
    const request: Promise<unknown> = navigator.locks
      .request(name, patient ? { signal: abort.signal } : { ifAvailable: true }, (lock) => {
        clearTimeout(timer);
        if (!lock) return resolve(undefined);
        return new Promise<void>((release) =>
          resolve(() => {
            const free = request.finally(() => freeing.get(name) === free && freeing.delete(name));
            freeing.set(name, free);
            release();
          }),
        );
      })
      // Where locks are not allowed, such as in a sandboxed frame, the guide shows.
      .catch(() => resolve(abort.signal.aborted ? undefined : () => {}));
  });
}
