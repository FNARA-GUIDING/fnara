import { sleep } from './locate.js';

/** If the page is still here after this, it probably stays: the click was on a download, for example. */
const LEAVE_MS = 5000;
/** Before the tour gives up a step for good, it waits this long. The next page may just be very slow. */
const GIVE_UP_MS = 30_000;
const LOOK_EVERY_MS = 100;

/** Not a place on the page the person is on. */
export function isOtherPage(url: string): boolean {
  const [page, hash] = new URL(url, location.href).href.split('#');
  return hash === undefined || page !== location.href.split('#')[0];
}

/** Does this click load another page in this tab? */
function followsLink(event: MouseEvent): boolean {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return false;
  const link = event.composedPath().find((node) => (node as Partial<Element>).matches?.('a[href],area[href]')) as HTMLAnchorElement | undefined;
  // In an iframe a link without a target changes only that iframe.
  const targets = link?.ownerDocument === document ? /^(_self|_parent|_top)?$/i : /^(_parent|_top)$/i;
  return !!link && !link.hasAttribute('download') && targets.test(link.target) && /^http/.test(link.protocol) && isOtherPage(link.href);
}

/**
 * Knows when the page is on its way out. The next one can take seconds to answer, and until then the old one
 * still runs: what is missing here may well be there.
 */
export function watchLeaving(signal: AbortSignal) {
  let since = 0;
  let click: Event | undefined;
  const begin = (by?: Event) => {
    since = Date.now();
    click = by;
  };
  // Also for a form, or a script that opens a page. Safari on phones does not send it, so links are looked at too.
  addEventListener('beforeunload', () => begin(), { signal });
  return {
    begin,
    clicked(event: MouseEvent): void {
      if (followsLink(event)) begin(event);
    },
    /** The site changed its page itself. */
    stays(): void {
      since = 0;
    },
    /** Waits until it is clear that the page stays. `givesUp`: the step will not show here, and so not on the next page either. */
    async settled(signal: AbortSignal, givesUp = false): Promise<void> {
      while (!signal.aborted && Date.now() - since < (givesUp ? GIVE_UP_MS : LEAVE_MS) && !click?.defaultPrevented) await sleep(LOOK_EVERY_MS);
    },
  };
}
