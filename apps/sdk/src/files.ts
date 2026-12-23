/** Where this script came from. Set by the script-tag build. A bundled SDK uses the `filesUrl` option. */
export const origin = { filesUrl: '', nonce: '' };

/** Adds a script tag. Resolves when the script has run. */
export function loadScript(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.async = true;
    if (origin.nonce) script.nonce = origin.nonce;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error(`Could not load ${url}`));
    };
    document.head.appendChild(script);
  });
}
