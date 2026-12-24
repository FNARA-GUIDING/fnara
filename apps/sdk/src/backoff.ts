const FIRST_MS = 5000;
const MAX_MS = 5 * 60_000;

/** Waits longer after each failure. A random part, so that many browsers do not come back at the same moment. */
export function createBackoff() {
  let failures = 0;
  let until = 0;
  return {
    get failures() {
      return failures;
    },
    /** How long to wait before the next try. */
    wait: () => Math.min(MAX_MS, Math.max(0, until - Date.now())),
    failed(): void {
      until = Date.now() + Math.min(MAX_MS, FIRST_MS * 2 ** failures++) * (0.5 + Math.random() / 2);
    },
    succeeded(): void {
      failures = until = 0;
    },
  };
}
