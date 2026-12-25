/** Two taps this close together are one double tap, also where the browser does not count them as one. */
export const DOUBLE_PRESS_MS = 500;

/** For a button in each row of a list, whose press moves another row under the pointer: the second press of a double click would hit that one. */
export class DoublePress {
  private last = -Infinity;

  isSecond(event: MouseEvent): boolean {
    // A key press is always meant for what has the focus.
    if (event.detail === 0) return false;
    const again = event.detail > 1 || event.timeStamp - this.last < DOUBLE_PRESS_MS;
    this.last = event.timeStamp;
    return again;
  }
}
