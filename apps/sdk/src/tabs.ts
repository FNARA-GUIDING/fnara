/** How long a tour that goes on waits for the page before it to let go. */
const WAIT_MS = 3000;

/**
 * Keeps a guide out of the other tabs, with a lock that the browser frees when the tab goes. Gives the function that
 * lets go, or undefined when another tab has the guide. `patient`: the page before this one may still have it.
 */
export function holdGuide(name: string, patient: boolean): Promise<(() => void) | undefined> {
  return new Promise((resolve) => {
    const abort = new AbortController();
    const timer = patient ? setTimeout(() => abort.abort(), WAIT_MS) : undefined;
    navigator.locks
      .request(name, patient ? { signal: abort.signal } : { ifAvailable: true }, (lock) => {
        clearTimeout(timer);
        if (!lock) return resolve(undefined);
        return new Promise<void>((release) => resolve(release));
      })
      // Where locks are not allowed, such as in a sandboxed frame, the guide shows.
      .catch(() => resolve(abort.signal.aborted ? undefined : () => {}));
  });
}
