import type { ElementTarget } from '@fnara/contracts';

/** An element in words, by the selector that a person reads best. Undefined when none is chosen. */
export function targetName({ selectors }: ElementTarget): string | undefined {
  const selector = selectors.find(({ kind }) => kind === 'role' || kind === 'text') ?? selectors[0];
  if (!selector?.value.trim()) return undefined;
  if (selector.kind === 'role') return selector.name ? `the “${selector.name}” ${selector.value}` : `the ${selector.value}`;
  return selector.kind === 'text' ? `“${selector.value}”` : `the element ${selector.kind === 'testid' ? `with data-testid “${selector.value}”` : selector.value}`;
}
