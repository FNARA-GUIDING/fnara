/**
 * Wraps everything the host page or the browser can call. An SDK error stops here, thrown or rejected.
 * Does nothing outside a browser, so server-side rendering can import and call the SDK.
 */
export function guard<A extends unknown[]>(run: (...args: A) => void | Promise<void>): (...args: A) => void {
  return (...args) => {
    if (typeof document === 'undefined') return;
    try {
      // Not `instanceof Promise`: zone.js replaces the global, and async functions still return the native one.
      run(...args)?.catch(() => {});
    } catch {
      // Silent on purpose: the page belongs to the customer.
    }
  };
}
