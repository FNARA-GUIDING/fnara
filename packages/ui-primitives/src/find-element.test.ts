// @vitest-environment jsdom
import type { ElementTarget, Selector } from '@fnara/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OVERLAY_ROOT_ID, describeElement, ensureShadowRoot, findElement, waitForElement } from './index.js';

const page = (html: string) => (document.body.innerHTML = html);
const pick = (css: string, root: ParentNode = document) => root.querySelector(css)!;
const target = (...selectors: Selector[]): ElementTarget => ({ selectors, grade: 'stable' });
const testid = (value: string): Selector => ({ kind: 'testid', value });
const missing = { element: null, grade: 'missing' };

function frame(html: string): Document {
  const doc = document.body.appendChild(document.createElement('iframe')).contentDocument!;
  doc.body.innerHTML = html;
  return doc;
}

beforeEach(() => page(''));

describe('page changes after an element was picked', () => {
  const row = (name: string) => `<li><b>${name}</b><button>Open ${name}</button><button>Remove</button></li>`;

  it('reordered list: follows the element, not its position', () => {
    page(`<ul>${row('Ana')}${row('Ben')}${row('Cai')}</ul>`);
    const saved = describeElement(pick('li:nth-child(2) button'));
    page(`<ul>${row('Cai')}${row('Ana')}${row('Ben')}</ul>`);
    expect(findElement(saved)).toEqual({ element: pick('li:nth-child(3) button'), grade: 'usable' });
  });

  it('reordered list: offers nothing for an element that only its position tells apart', () => {
    page(`<ul>${row('Ana')}${row('Ben')}</ul>`);
    expect(describeElement(pick('li:nth-child(2) button:last-child'))).toEqual({ selectors: [], grade: 'missing' });
  });

  it('list item removed: does not fall through to its neighbour', () => {
    page(`<ul>${row('Ana')}${row('Ben')}${row('Cai')}</ul>`);
    const saved = describeElement(pick('li:nth-child(2) button'));
    pick('li:nth-child(2)').remove();
    expect(findElement(saved)).toEqual(missing);
  });

  it('renamed class: still found, and classes are never written', () => {
    page('<form id="project"><div class="css-1x2y"><i class="icon_a8f3"></i></div></form>');
    const saved = describeElement(pick('i'));
    expect(JSON.stringify(saved)).not.toMatch(/css-|icon/);
    for (const el of document.querySelectorAll('[class]')) el.className = 'other';
    expect(findElement(saved)).toEqual({ element: pick('i'), grade: 'fragile' });
  });

  it('changed text: found by its test id, or by structure with a lower grade', () => {
    page('<main><p><button data-testid="save">Save</button></p><nav><button>Next</button></nav></main>');
    const save = describeElement(pick('p button'));
    const next = describeElement(pick('nav button'));
    pick('p button').textContent = 'Store';
    pick('nav button').textContent = 'Continue';
    expect(findElement(save)).toEqual({ element: pick('p button'), grade: 'stable' });
    expect(next.grade).toBe('usable');
    expect(findElement(next)).toEqual({ element: pick('nav button'), grade: 'fragile' });
  });
});

describe('equal matches', () => {
  it.each<[string, Selector]>([
    ['testid', testid('a')],
    ['css', { kind: 'css', value: 'button' }],
    ['role', { kind: 'role', value: 'button', name: 'Edit' }],
    ['text', { kind: 'text', value: 'Edit' }],
  ])('two by %s count as not found', (_, selector) => {
    page('<button data-testid="a">Edit</button>');
    expect(findElement(target(selector)).element).toBe(pick('button'));
    page('<button data-testid="a">Edit</button><button data-testid="a">Edit</button>');
    expect(findElement(target(selector))).toEqual(missing);
  });

  it('counts matches across shadow roots and iframes', () => {
    page('<button data-testid="a"></button><div></div>');
    pick('div').attachShadow({ mode: 'open' }).innerHTML = '<button data-testid="a"></button>';
    expect(findElement(target(testid('a')))).toEqual(missing);
    page('<button data-testid="a"></button>');
    frame('<button data-testid="a"></button>');
    expect(findElement(target(testid('a')))).toEqual(missing);
  });

  it('uses the next selector when the first is not unique', () => {
    page('<button data-testid="a">Edit</button><button data-testid="a">Copy</button>');
    expect(findElement(target(testid('a'), { kind: 'text', value: 'Copy' }))).toEqual({
      element: pick('body > button:last-child'),
      grade: 'usable',
    });
  });
});

describe('findElement', () => {
  it('finds inside nested open shadow roots and same-origin iframes', () => {
    page('<div></div>');
    const outer = pick('div').attachShadow({ mode: 'open' });
    outer.innerHTML = '<section></section>';
    const inner = pick('section', outer).attachShadow({ mode: 'open' });
    inner.innerHTML = '<button data-testid="deep"></button>';
    const framed = frame('<button data-testid="framed"></button>');
    expect(findElement(target(testid('deep'))).element).toBe(pick('button', inner));
    expect(findElement(target(testid('framed'))).element).toBe(pick('button', framed));
  });

  it('ignores our own overlay', () => {
    page('');
    ensureShadowRoot(OVERLAY_ROOT_ID).append(document.createElement('button'));
    expect(findElement(target({ kind: 'css', value: 'button' }))).toEqual(missing);
  });

  it('searches a shadow root of the website, also when its id starts like ours', () => {
    page('<div id="fnara-demo"></div>');
    const inner = pick('div').attachShadow({ mode: 'open' });
    inner.innerHTML = '<button></button>';
    expect(findElement(target({ kind: 'css', value: 'button' })).element).toBe(pick('button', inner));
  });

  it('ignores a shadow root that this bundle made, whatever its id', () => {
    page('');
    ensureShadowRoot('fnara-studio-root').append(document.createElement('button'));
    expect(findElement(target({ kind: 'css', value: 'button' }))).toEqual(missing);
  });

  it('counts a button and the span that fills it once', () => {
    page('<button><span> Save\n draft </span></button><script>Save draft</script>');
    expect(findElement(target({ kind: 'text', value: 'Save draft' })).element).toBe(pick('span'));
  });

  it.each([
    ['<a>Open <svg><title>External</title></svg> docs</a>', 'a'],
    ['<button>Open <style>i { color: red }</style>docs</button>', 'button'],
    ['<label>Open <select><option>1</option></select> docs</label>', 'label'],
  ])('reads text around a part that is not text: %s', (html, css) => {
    const text = target({ kind: 'text', value: 'Open docs' });
    page(html);
    expect(findElement(text)).toEqual({ element: pick(css), grade: 'usable' });
    page(`<p>Open docs</p>${html}`);
    expect(findElement(text)).toEqual(missing);
  });

  it('counts an element and an equal option inside it as two', () => {
    page('<label>Iceland <select><option>Iceland</option></select></label>');
    expect(findElement(target({ kind: 'text', value: 'Iceland' }))).toEqual(missing);
    page('<label>Country <select><option>Iceland</option></select></label>');
    expect(findElement(target({ kind: 'text', value: 'Iceland' })).element).toBe(pick('option'));
  });

  it.each([
    ['<button aria-label="Close">x</button>', 'button', 'Close'],
    ['<div role="button">Close</div>', 'button', 'Close'],
    ['<input type="submit" value="Send">', 'button', 'Send'],
    ['<a href="/x"><img alt=""> Docs</a>', 'link', 'Docs'],
    ['<label>Email <input></label>', 'textbox', 'Email'],
    ['<label for="e">Work</label><label for="e">Email</label><input id="e">', 'textbox', 'Work Email'],
    ['<label for="b">Dark mode</label><button id="b">Off</button>', 'button', 'Dark mode'],
    ['<h2 id="t">Plan</h2><nav aria-labelledby="t"></nav>', 'navigation', 'Plan'],
    ['<select title="Country"><option>Iceland</option></select>', 'combobox', 'Country'],
  ])('reads role and name of %s', (html, value, name) => {
    page(html);
    expect(findElement(target({ kind: 'role', value, name })).grade).toBe('usable');
    expect(findElement(target({ kind: 'role', value, name: `${name}!` }))).toEqual(missing);
  });

  it.each([
    ['#go', 'stable'],
    ['button[name="go"]', 'stable'],
    ['[aria-label="Go"]', 'stable'],
    ['[data-state="open"]', 'fragile'],
    ['.go', 'fragile'],
    ['#go:first-child', 'fragile'],
    ['body > button', 'fragile'],
  ])('grades %s as %s', (value, grade) => {
    page('<button id="go" name="go" aria-label="Go" data-state="open" class="go"></button>');
    expect(findElement(target({ kind: 'css', value })).grade).toBe(grade);
  });

  it('copes with a custom element that has its own `labels`', () => {
    page('<x-chart role="img">Sales</x-chart>');
    Object.assign(pick('x-chart'), { labels: { x: 'Month' } });
    expect(findElement(target({ kind: 'role', value: 'img', name: 'Sales' })).element).toBe(pick('x-chart'));
  });

  it('reads a label in the same shadow root', () => {
    page('<label for="e">Phone</label><div></div>');
    const root = pick('div').attachShadow({ mode: 'open' });
    root.innerHTML = '<label for="e">Email</label><input id="e">';
    expect(findElement(target({ kind: 'role', value: 'textbox', name: 'Email' })).element).toBe(pick('input', root));
    expect(findElement(target({ kind: 'role', value: 'textbox', name: 'Phone' }))).toEqual(missing);
  });

  it('never asks a control for its labels: in a browser each time walks the whole page', () => {
    page(`<label>All <button>x</button></label>${'<button>Edit</button>'.repeat(50)}<button>Save</button>`);
    const read = vi.spyOn(HTMLButtonElement.prototype, 'labels', 'get');
    const saved = describeElement(pick('body > button:last-child'));
    expect(saved.selectors[0]).toEqual({ kind: 'role', value: 'button', name: 'Save' });
    expect(findElement(saved).element).toBe(pick('body > button:last-child'));
    expect(findElement(target({ kind: 'role', value: 'button', name: 'All x' })).element).toBe(pick('label button'));
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
  });

  it('treats invalid CSS as no match', () => {
    expect(findElement(target({ kind: 'css', value: 'a[' }))).toEqual(missing);
  });
});

describe('waitForElement', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const add = (html: string, parent: Element | ShadowRoot = document.body) => (parent.innerHTML += html);
  const button = '<button data-testid="late">Late</button>';

  /** Resolves with the result, or `undefined` if still waiting after `ms`. */
  async function after(ms: number, waiting: Promise<unknown>) {
    let result: unknown;
    void waiting.then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(ms);
    return result;
  }

  it('finds an element added late, without polling', async () => {
    const search = vi.spyOn(document, 'querySelectorAll');
    const waiting = waitForElement(target(testid('late')));
    const calls = search.mock.calls.length;
    expect(await after(2000, waiting)).toBeUndefined();
    expect(search.mock.calls.length).toBe(calls);
    search.mockRestore();
    add(button);
    expect(await after(100, waiting)).toEqual({ element: pick('button'), grade: 'stable' });
  });

  it('pauses longer after a slow search, and still looks at the time limit', async () => {
    let clock = 0;
    const now = vi.spyOn(performance, 'now').mockImplementation(() => (clock += 200)); // Every search takes 200 ms.
    const waiting = waitForElement(target(testid('late')), { timeoutMs: 1500 });
    add(button);
    expect(await after(900, waiting)).toBeUndefined();
    expect(await after(200, waiting)).toEqual({ element: pick('button'), grade: 'stable' });

    page('');
    const cutShort = waitForElement(target(testid('late')), { timeoutMs: 500 });
    add(button);
    expect(await after(400, cutShort)).toBeUndefined();
    expect(await after(100, cutShort)).toEqual({ element: pick('button'), grade: 'stable' });
    now.mockRestore();
  });

  it('sees an attribute that changes late', async () => {
    page('<p>Loading</p>');
    const waiting = waitForElement(target(testid('late')));
    pick('p').setAttribute('data-testid', 'late');
    expect(await after(100, waiting)).toEqual({ element: pick('p'), grade: 'stable' });
  });

  it('sees a text that changes late', async () => {
    page('<p>Loading</p>');
    const waiting = waitForElement(target({ kind: 'text', value: 'Ready' }));
    pick('p').firstChild!.nodeValue = 'Ready';
    expect(await after(100, waiting)).toEqual({ element: pick('p'), grade: 'usable' });
  });

  it('sees changes inside a shadow root that itself came late', async () => {
    const waiting = waitForElement(target(testid('late')));
    const host = document.body.appendChild(document.createElement('div'));
    const root = host.attachShadow({ mode: 'open' });
    expect(await after(100, waiting)).toBeUndefined();
    add(button, root);
    expect(await after(100, waiting)).toEqual({ element: pick('button', root), grade: 'stable' });
  });

  it('sees a custom element that is defined late', async () => {
    page('<late-card></late-card>');
    const waiting = waitForElement(target(testid('late')));
    customElements.define(
      'late-card',
      class extends HTMLElement {
        constructor() {
          super();
          this.attachShadow({ mode: 'open' }).innerHTML = button;
        }
      },
    );
    expect(await after(100, waiting)).toMatchObject({ grade: 'stable' });
  });

  it('sees changes inside an iframe', async () => {
    const doc = frame('');
    const waiting = waitForElement(target(testid('late')));
    add(button, doc.body);
    expect(await after(100, waiting)).toEqual({ element: pick('button', doc), grade: 'stable' });
  });

  it('sees an iframe that gets a new document', async () => {
    frame('');
    const waiting = waitForElement(target(testid('late')));
    expect(await after(100, waiting)).toBeUndefined();
    // A navigation changes nothing in the outer page. Only `load` tells.
    const loaded = document.implementation.createHTMLDocument();
    loaded.body.innerHTML = button;
    Object.defineProperty(pick('iframe'), 'contentDocument', { value: loaded });
    expect(await after(100, waiting)).toBeUndefined();
    pick('iframe').dispatchEvent(new Event('load'));
    expect(await after(100, waiting)).toEqual({ element: pick('button', loaded), grade: 'stable' });
  });

  it('gives up at the time limit, also when two equal elements came', async () => {
    const waiting = waitForElement(target(testid('late')), { timeoutMs: 1000 });
    add(button + button);
    expect(await after(990, waiting)).toBeUndefined();
    expect(await after(20, waiting)).toEqual(missing);
  });

  it('holds a weaker match back until the time limit', async () => {
    page('<a href="/">Late</a>');
    const selectors = target(testid('late'), { kind: 'text', value: 'Late' });
    const waiting = waitForElement(selectors, { timeoutMs: 1000 });
    expect(await after(500, waiting)).toBeUndefined();
    add(button);
    expect(await after(100, waiting)).toEqual({ element: pick('button'), grade: 'stable' });
    pick('button').remove();
    expect(await after(1000, waitForElement(selectors, { timeoutMs: 1000 }))).toEqual({ element: pick('a'), grade: 'usable' });
  });

  it('holds a later selector back also when it has the same grade as the first', async () => {
    page('<h2>Late</h2>');
    const waiting = waitForElement(target({ kind: 'role', value: 'button', name: 'Late' }, { kind: 'text', value: 'Late' }));
    expect(await after(500, waiting)).toBeUndefined();
    add('<button>Late</button>');
    expect(await after(100, waiting)).toEqual({ element: pick('button'), grade: 'usable' });
  });

  it('keeps an error in a later search away from the page', async () => {
    const waiting = waitForElement(target(testid('late')));
    const search = vi.spyOn(document, 'querySelectorAll').mockImplementation(() => {
      throw new Error('broken page');
    });
    add('<p></p>');
    expect(await after(100, waiting)).toEqual(missing);
    search.mockRestore();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops when aborted', async () => {
    const abort = new AbortController();
    const waiting = waitForElement(target(testid('late')), { signal: abort.signal });
    abort.abort();
    expect(await after(0, waiting)).toEqual(missing);
    add(button);
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(await after(0, waitForElement(target(testid('late')), { signal: abort.signal }))).toEqual(missing);
  });
});
