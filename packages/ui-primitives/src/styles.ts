const added = new WeakMap<ShadowRoot, Set<string>>();

/**
 * Adds a style sheet to a shadow root, once. Not as a `<style>` element: a content security policy without
 * `unsafe-inline` blocks those, but not a sheet made by a script. Old browsers cannot make one, and get the element.
 */
export function addStyles(root: ShadowRoot, css: string): void {
  const known = added.get(root) ?? new Set();
  if (known.has(css)) return;
  added.set(root, known.add(css));
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  } catch {
    const style = root.ownerDocument.createElement('style');
    style.textContent = css;
    root.append(style);
  }
}
