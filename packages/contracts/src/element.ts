/** `css` also covers stable attributes such as `[name="email"]`. `testid` is the `data-testid` value. */
export type Selector =
  | { kind: 'css' | 'text' | 'testid'; value: string }
  /** `value` is the ARIA role, `name` the visible or accessible name. */
  | { kind: 'role'; value: string; name?: string };

/** How far the selectors can be trusted, as seen when the element was picked. */
export type ElementGrade = 'stable' | 'usable' | 'fragile' | 'missing';

export interface ElementTarget {
  /** Ranked, best first. The first one that finds exactly one element wins. */
  selectors: Selector[];
  grade: ElementGrade;
}
