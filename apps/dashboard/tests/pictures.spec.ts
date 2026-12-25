import AxeBuilder from '@axe-core/playwright';
import type { TourContent, TourStep } from '@fnara/contracts';
import { expect, test, type Page, type Route } from '@playwright/test';
import { Backend, at, guides, tidemark } from './backend';
import { pressTime } from './press-time';

const tour = '00000000-0000-0000-0000-0000000000a1';
const targeting = { pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'once', delaySeconds: 0, priority: 50 };
const step = (id: string, title: string): TourStep => ({
  id,
  placement: 'center',
  size: 'medium',
  dim: true,
  advance: { type: 'button' },
  onMissing: 'wait',
  blocks: [{ type: 'heading', id: `${id}-title`, text: title }],
});

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const boat = { name: 'boat.png', mimeType: 'image/png', buffer: png };
const address = 'https://files.example/boat.png';
const copy = (width: number) => `https://files.example/boat-${width}.png`;

/** Holds an answer back until the test lets it go. */
const gate = () => {
  let release!: () => void;
  const released = new Promise<void>((done) => (release = done));
  return { released, release };
};

/** The upload part of the API and of storage, on top of the fake backend. */
class Pictures {
  readonly calls: string[] = [];
  /** `PUT` waits for this. */
  storage?: Promise<void>;
  /** The check waits for this. */
  checking?: Promise<void>;
  /** The next `PUT`s that do not arrive. */
  lost = 0;
  /** The next checks that do not get through. */
  unreachable = 0;
  refusal?: string;
  /** The next checks that find no file. */
  missing = 0;
  /** The next refusals whose answer does not arrive. The API has removed the file by then. */
  unheard = 0;
  /** No check finds a file, also after it was sent again. */
  gone = false;
  private removed = false;
  /** The widths of the smaller copies that the check answers with. */
  variants: number[] = [];

  async answer(page: Page): Promise<void> {
    await page.route(/\/assets(\/|$)/, (route) => this.api(route));
    await page.route('https://storage.example/**', (route) => this.put(route));
    await page.route('https://files.example/**', (route) => route.fulfill({ contentType: 'image/png', body: png }));
  }

  private async api(route: Route): Promise<void> {
    const request = route.request();
    if (request.method() !== 'POST') return route.fallback();
    const { pathname } = new URL(request.url());
    if (pathname.endsWith('/assets')) {
      this.calls.push(`start ${JSON.stringify(request.postDataJSON())}`);
      this.removed = false;
      return route.fulfill({ status: 201, json: { id: 'asset-1', uploadUrl: 'https://storage.example/asset-1' } });
    }
    this.calls.push('check');
    await this.checking;
    if (this.unreachable-- > 0) return route.abort();
    if (this.missing-- > 0) return route.fulfill({ status: 409, json: { code: 'conflict', message: 'The file has not arrived yet. Upload it first.', fields: [], requestId: 'r' } });
    if (this.removed || this.gone) return route.fulfill({ status: 404, json: { code: 'not_found', message: 'This does not exist, or you have no access to it.', fields: [], requestId: 'r' } });
    if (this.refusal && this.unheard-- > 0) {
      this.removed = true;
      return route.abort();
    }
    if (this.refusal) return route.fulfill({ status: 400, json: { code: 'invalid_input', message: 'No.', fields: [{ path: 'file', message: this.refusal }], requestId: 'r' } });
    return route.fulfill({ json: { id: 'asset-1', url: address, type: 'image/png', size: png.length, width: 1, height: 1, variants: this.variants.map((width) => ({ width, url: copy(width) })) } });
  }

  private async put(route: Route): Promise<void> {
    const request = route.request();
    if (request.method() !== 'PUT') return route.fulfill({ status: 204, headers: cors });
    this.calls.push(`put ${request.headers()['content-type']}`);
    await this.storage;
    if (this.lost-- > 0) return route.abort();
    return route.fulfill({ status: 200, headers: cors, json: {} });
  }
}
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'PUT' };

const open = async (page: Page, content: TourContent = { showProgress: false, showBack: true, steps: [step('one', 'Welcome'), step('two', 'Pick a boat')] }) => {
  const backend = await new Backend().signIn(page);
  backend.guides = guides();
  backend.guides[0]!.draft = { targeting, content } as Record<string, unknown>;
  const pictures = new Pictures();
  await pictures.answer(page);
  await page.goto(at(tidemark, `guides/${tour}`));
  await expect(page.getByRole('heading', { name: 'Steps', exact: true })).toBeVisible();
  const steps = () => (backend.guides[0]!.draft['content'] as TourContent).steps;
  const images = () => steps().map((s) => s.blocks.flatMap((block) => (block.type === 'image' ? [{ url: block.url, alt: block.alt }] : [])));
  return { backend, pictures, images };
};

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Add a picture' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const addBlock = async (page: Page) => {
  await button(page, 'Add block').click();
  await page.getByRole('menuitem', { name: 'Picture' }).click();
  await expect(dialog(page)).toBeVisible();
};
const give = async (page: Page, file: { name: string; mimeType: string; buffer: Buffer } | (typeof boat)[] = boat) => {
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Choose a file').click();
  await (await chooser).setFiles(file);
};
const alt = (page: Page) => dialog(page).getByLabel('Description for screen readers');

test('a picture is uploaded, described and put into the block, by keyboard', async ({ page }) => {
  const { pictures, images } = await open(page);
  // Listened for from here: asked for right before a key press, the browser is not always ready to hand it over.
  const chooser = page.waitForEvent('filechooser');
  await addBlock(page);
  await expect(dialog(page)).toContainText('PNG, JPEG, GIF, WebP, AVIF or SVG, up to 20 MB (SVG up to 2 MB).');
  await expect(button(page, 'Choose a file')).toBeFocused();
  const stored = gate();
  const checked = gate();
  pictures.storage = stored.released;
  pictures.checking = checked.released;
  await page.keyboard.press('Enter');
  await (await chooser).setFiles(boat);

  await expect(dialog(page).getByRole('progressbar', { name: 'Uploading the picture' })).toBeVisible();
  await expect(button(page, 'Cancel')).toBeFocused();
  stored.release();
  await expect(dialog(page).getByRole('progressbar', { name: 'Checking the picture' })).toBeVisible();
  // Nothing is in the draft before the picture has passed.
  expect(images()[0]!.every(({ url }) => url === '')).toBe(true);
  checked.release();

  await expect(alt(page)).toBeFocused();
  await expect(dialog(page)).toContainText('People who cannot see the picture hear this instead.');
  await page.keyboard.press('Enter');
  await expect(dialog(page).getByRole('alert')).toHaveText('Describe the picture, or say that it is only decoration.');
  await page.keyboard.type('A red boat');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect.poll(() => images()[0]).toEqual([{ url: address, alt: 'A red boat' }]);
  await expect(page.locator('app-block-editor img')).toHaveAttribute('alt', 'A red boat');
  expect(pictures.calls).toEqual([`start {"type":"image/png","size":${png.length}}`, 'put image/png', 'check']);
});

for (const [widths, stored] of [
  [[320, 640, 1280], copy(1280)],
  [[320, 640], address],
] as const) {
  test(`a tour stores the smallest copy that is sharp on its widest card, of ${widths.join(', ')}`, async ({ page }) => {
    const { pictures, images } = await open(page);
    pictures.variants = [...widths];
    await addBlock(page);
    await give(page);
    await alt(page).fill('A boat');
    await button(page, 'Add picture').click();
    await expect.poll(() => images()[0]).toEqual([{ url: stored, alt: 'A boat' }]);
  });
}

test('a picture that is only decoration is saved without a description, and a new file starts without either', async ({ page }) => {
  const { images } = await open(page);
  await addBlock(page);
  await give(page);
  // What was typed before does not count then.
  await alt(page).fill('A boat');
  await dialog(page).getByLabel('Only decoration').check();
  await expect(alt(page)).toBeDisabled();
  await button(page, 'Add picture').click();
  await expect.poll(() => images()[0]).toEqual([{ url: address, alt: '' }]);

  await button(page, 'Replace picture').click();
  await give(page);
  await expect(dialog(page).getByLabel('Only decoration')).not.toBeChecked();
  await expect(alt(page)).toHaveValue('');
  await button(page, 'Cancel').click();
  await expect(button(page, 'Replace picture')).toBeFocused();
});

test('the description of a picture that is replaced is not taken over', async ({ page }) => {
  const { images } = await open(page);
  await addBlock(page);
  await give(page);
  await alt(page).fill('A red boat');
  await button(page, 'Add picture').click();
  await button(page, 'Replace picture').click();
  await give(page);
  await expect(alt(page)).toHaveValue('');
  // Pressed at once: nothing is added with words about the other picture.
  await button(page, 'Add picture').click();
  await expect(dialog(page).getByRole('alert')).toHaveText('Describe the picture, or say that it is only decoration.');
  await button(page, 'Cancel').click();
  await expect.poll(() => images()[0]).toEqual([{ url: address, alt: 'A red boat' }]);
});

test('a refusal that was not heard is heard at the next try', async ({ page }) => {
  const { pictures } = await open(page);
  await addBlock(page);
  pictures.refusal = 'Use a picture of at most 50 megapixels.';
  pictures.unheard = 1;
  await give(page);
  await expect(button(page, 'Try again')).toBeVisible();
  pictures.calls.length = 0;
  await button(page, 'Try again').click();
  // Its row is gone, so there is nothing to check: the file goes again within the same try.
  await expect(dialog(page).getByRole('alert')).toHaveText('“boat.png” was not added. Use a picture of at most 50 megapixels.');
  expect(pictures.calls.map((call) => call.split(' ')[0])).toEqual(['check', 'start', 'put', 'check']);
});

test('a file that is not found even when it is sent again is not sent a third time', async ({ page }) => {
  const { pictures } = await open(page);
  await addBlock(page);
  pictures.unreachable = 1;
  await give(page);
  await expect(button(page, 'Try again')).toBeVisible();
  pictures.gone = true;
  pictures.calls.length = 0;
  await button(page, 'Try again').click();
  await expect(dialog(page).getByRole('alert')).toHaveText('This does not exist, or you have no access to it.');
  expect(pictures.calls.map((call) => call.split(' ')[0])).toEqual(['check', 'start', 'put', 'check']);
});

for (const [way, leave] of [
  ['Cancel', (page: Page) => button(page, 'Cancel').click()],
  ['Escape', (page: Page) => page.keyboard.press('Escape')],
] as const) {
  test(`${way} while a file that was not found is sent again stops it`, async ({ page }) => {
    const { pictures, images } = await open(page);
    await addBlock(page);
    pictures.unreachable = 1;
    await give(page);
    await expect(button(page, 'Try again')).toBeVisible();
    pictures.gone = true;
    pictures.calls.length = 0;
    const stored = gate();
    pictures.storage = stored.released;
    const set = await pressTime(page);
    await button(page, 'Try again').click();
    await expect.poll(() => pictures.calls.length).toBe(3);
    // Later than a double press.
    await set(11_000);
    const given = page.waitForEvent('requestfailed', (request) => request.method() === 'PUT');
    await leave(page);
    await given;
    await expect(dialog(page)).toBeHidden();
    stored.release();
    await expect.poll(() => images()[0]).toEqual([{ url: '', alt: '' }]);
    expect(pictures.calls.map((call) => call.split(' ')[0])).toEqual(['check', 'start', 'put']);
  });
}

for (const [way, pressTwice] of [
  [
    'click',
    async (page: Page) => {
      const { x, y, width, height } = (await button(page, 'Try again').boundingBox())!;
      // Near the right edge, which the wider button shares with the narrower one.
      const press = () => page.mouse.click(x + width - 8, y + height / 2);
      await press();
      // Not `dblclick`: its second press can come before the page has changed.
      await expect(button(page, 'Cancel')).toBeVisible();
      await expect(dialog(page)).toContainText('Uploading…');
      await press();
    },
  ],
  [
    'Enter',
    async (page: Page) => {
      await button(page, 'Try again').press('Enter');
      // The focus is on the button that took its place.
      await expect(page.locator('app-picture-dialog [data-focus]')).toBeFocused();
      await page.keyboard.press('Enter');
    },
  ],
] as const) {
  test(`a double ${way} on Try again does not cancel`, async ({ page }) => {
    const { pictures } = await open(page);
    await addBlock(page);
    pictures.lost = 1;
    await give(page);
    await expect(button(page, 'Try again')).toBeFocused();
    const stored = gate();
    pictures.storage = stored.released;
    const set = await pressTime(page);
    await pressTwice(page);
    await expect(dialog(page)).toContainText('Uploading…');
    // Later, Cancel does what it says.
    await set(10_500);
    await button(page, 'Cancel').click();
    await expect(dialog(page)).toBeHidden();
    stored.release();
  });
}

test('the second press of a double press does not cancel after a quick refusal, and Escape still does', async ({ page }) => {
  const { pictures } = await open(page);
  await addBlock(page);
  pictures.unreachable = 1;
  await give(page);
  await expect(button(page, 'Try again')).toBeVisible();
  pictures.refusal = 'This picture is broken.';
  await pressTime(page);
  await button(page, 'Try again').click();
  await expect(dialog(page).getByRole('alert')).toContainText('was not added');
  await button(page, 'Cancel').click();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
});

test('a press beside the dialog closes it only while no file is chosen', async ({ page }) => {
  const { pictures } = await open(page);
  const beside = () => page.mouse.click(5, 5);
  await addBlock(page);
  await beside();
  await expect(dialog(page)).toBeHidden();

  await button(page, 'Choose picture').click();
  const stored = gate();
  const checked = gate();
  pictures.storage = stored.released;
  pictures.checking = checked.released;
  pictures.unreachable = 1;
  await give(page);
  await expect(dialog(page).getByRole('progressbar', { name: 'Uploading the picture' })).toBeVisible();
  await beside();
  await expect(dialog(page)).toBeVisible();
  stored.release();
  await expect(dialog(page).getByRole('progressbar', { name: 'Checking the picture' })).toBeVisible();
  await beside();
  await expect(dialog(page)).toBeVisible();
  checked.release();
  await expect(button(page, 'Try again')).toBeVisible();
  await beside();
  await button(page, 'Try again').click();
  await alt(page).fill('A boat');
  await beside();
  await expect(alt(page)).toHaveValue('A boat');
  // The dialog stayed, and so did the focus.
  await expect(alt(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
});

test('a check that takes over a minute, and an upload that stands still for one, can be tried again', async ({ page }) => {
  await page.clock.install();
  const { pictures } = await open(page);
  await addBlock(page);
  const checked = gate();
  pictures.checking = checked.released;
  await give(page);
  await expect.poll(() => pictures.calls).toContain('check');
  await page.clock.fastForward(55_000);
  await expect(dialog(page).getByRole('progressbar', { name: 'Checking the picture' })).toBeVisible();
  await page.clock.fastForward(10_000);
  await expect(dialog(page).getByRole('alert')).toHaveText('We could not reach the server. Check your connection and try again.');
  await expect(button(page, 'Try again')).toBeVisible();
  checked.release();

  await button(page, 'Cancel').click();
  await button(page, 'Choose picture').click();
  const stored = gate();
  pictures.storage = stored.released;
  pictures.calls.length = 0;
  await give(page);
  await expect.poll(() => pictures.calls.length).toBe(2);
  await page.clock.fastForward(65_000);
  await expect(dialog(page).getByRole('alert')).toHaveText('The file could not be sent. Check your connection and try again.');
  await expect(button(page, 'Try again')).toBeVisible();
  stored.release();
});

test('a link or a picture that is dragged from another page does not take the person away', async ({ page }) => {
  await open(page);
  await addBlock(page);
  const drop = (selector: string) =>
    page.locator(selector).evaluate((target) => {
      const data = new DataTransfer();
      data.setData('text/uri-list', 'https://elsewhere.example/boat.png');
      return ['dragover', 'drop'].map((type) => {
        const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data });
        target.dispatchEvent(event);
        return event.defaultPrevented;
      });
    });
  for (const selector of ['app-picture-dialog dialog header', 'app-picture-dialog [data-drop]']) {
    await button(page, 'Cancel').click();
    await button(page, 'Choose picture').click();
    await expect(dialog(page).getByRole('alert')).toHaveCount(0);
    expect(await drop(selector)).toEqual([true, true]);
    await expect(dialog(page).getByRole('alert')).toHaveText('Only files can be dropped here.');
  }
});

test('a file that cannot be used is refused in words, before anything is sent', async ({ page }) => {
  const { pictures } = await open(page);
  await addBlock(page);
  const said = dialog(page).getByRole('alert');
  await give(page, { name: 'plan.pdf', mimeType: 'application/pdf', buffer: png });
  await expect(said).toHaveText('“plan.pdf” was not uploaded. Use a PNG, JPEG, GIF, WebP, AVIF or SVG picture.');
  await give(page, { name: 'huge.png', mimeType: 'image/png', buffer: Buffer.alloc(20 * 1024 * 1024 + 1) });
  await expect(said).toHaveText('“huge.png” was not uploaded. Use a picture of at most 20 MB.');
  await give(page, { name: 'empty.png', mimeType: 'image/png', buffer: Buffer.alloc(0) });
  await expect(said).toHaveText('“empty.png” was not uploaded. This file is empty.');
  await give(page, { name: 'big.svg', mimeType: 'image/svg+xml', buffer: Buffer.alloc(2 * 1024 * 1024 + 1) });
  await expect(said).toHaveText('“big.svg” was not uploaded. Use an SVG of at most 2 MB.');
  await give(page, [boat, boat]).catch(() => {});
  expect(pictures.calls).toEqual([]);
});

test('a file is dropped on the target, one at a time, and one dropped beside it does not leave the page', async ({ page }) => {
  const { pictures, images } = await open(page);
  await addBlock(page);
  const drop = (selector: string, names: string[]) =>
    page.locator(selector).evaluate((target, names) => {
      const data = new DataTransfer();
      for (const name of names) data.items.add(new File(['x'], name, { type: 'image/png' }));
      const over = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data });
      target.dispatchEvent(over);
      const event = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data });
      target.dispatchEvent(event);
      return over.defaultPrevented && event.defaultPrevented;
    }, names);
  expect(await drop('app-picture-dialog dialog header', ['boat.png'])).toBe(true);
  expect(pictures.calls).toEqual([]);
  await drop('app-picture-dialog [data-drop]', ['a.png', 'b.png']);
  await expect(dialog(page).getByRole('alert')).toHaveText('Choose one picture at a time.');
  expect(await drop('app-picture-dialog [data-drop]', ['boat.png'])).toBe(true);
  await alt(page).fill('A boat');
  await button(page, 'Add picture').click();
  await expect.poll(() => images()[0]).toEqual([{ url: address, alt: 'A boat' }]);
});

test('a lost upload and a lost check can be tried again, and a refused file says why', async ({ page }) => {
  const { pictures } = await open(page);
  await addBlock(page);
  pictures.lost = 1;
  await give(page);
  await expect(dialog(page).getByRole('alert')).toHaveText('The file could not be sent. Check your connection and try again.');
  await expect(button(page, 'Try again')).toBeFocused();
  pictures.unreachable = 1;
  await button(page, 'Try again').click();
  await expect(dialog(page).getByRole('alert')).toHaveText('We could not reach the server. Check your connection and try again.');
  pictures.calls.length = 0;
  const set = await pressTime(page);
  await button(page, 'Try again').click();
  await expect(alt(page)).toBeVisible();
  // The file had arrived: only the check is repeated.
  expect(pictures.calls).toEqual(['check']);
  // Later than a double press.
  await set(11_000);
  await button(page, 'Cancel').click();

  pictures.refusal = 'Use a picture of at most 50 megapixels.';
  await button(page, 'Choose picture').click();
  await give(page);
  await expect(dialog(page).getByRole('alert')).toHaveText('“boat.png” was not added. Use a picture of at most 50 megapixels.');
  await expect(button(page, 'Choose a file')).toBeFocused();
});

test('a file that did not arrive after all is sent again', async ({ page }) => {
  const { pictures } = await open(page);
  await addBlock(page);
  pictures.missing = 1;
  await give(page);
  await expect(dialog(page).getByRole('alert')).toHaveText('The file has not arrived yet. Upload it first.');
  pictures.calls.length = 0;
  await button(page, 'Try again').click();
  await expect(alt(page)).toBeVisible();
  expect(pictures.calls.map((call) => call.split(' ')[0])).toEqual(['start', 'put', 'check']);
});

for (const [outcome, unreachable] of [
  ['passes', 0],
  ['gets lost', 1],
] as const) {
  test(`a check that was given up and then ${outcome} does not reach the next dialog`, async ({ page }) => {
    const { pictures } = await open(page);
    await addBlock(page);
    const checked = gate();
    pictures.checking = checked.released;
    pictures.unreachable = unreachable;
    await give(page);
    await expect.poll(() => pictures.calls).toContain('check');
    await button(page, 'Cancel').click();
    await button(page, 'Choose picture').click();
    await expect(button(page, 'Choose a file')).toBeVisible();
    const answered = unreachable ? page.waitForEvent('requestfailed', (request) => request.url().endsWith('/check')) : page.waitForResponse(/assets\/asset-1\/check/);
    checked.release();
    await answered;
    // What the answer changes would be on the page by now.
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done))));
    await expect(button(page, 'Choose a file')).toBeVisible();
    await expect(dialog(page).getByRole('alert')).toHaveCount(0);
  });
}

/** The answers of an upload that was given up must not do anything. */
for (const [way, leave] of [
  ['Cancel', (page: Page) => button(page, 'Cancel').click()],
  ['Escape', (page: Page) => page.keyboard.press('Escape')],
] as const) {
  test(`${way} while it uploads leaves the draft as it was`, async ({ page }) => {
    const { pictures, images } = await open(page);
    await addBlock(page);
    const stored = gate();
    pictures.storage = stored.released;
    await give(page);
    await expect.poll(() => pictures.calls.length).toBe(2);
    const given = page.waitForEvent('requestfailed', (request) => request.method() === 'PUT');
    await leave(page);
    await given;
    await expect(dialog(page)).toBeHidden();
    stored.release();
    await expect.poll(() => images()[0]).toEqual([{ url: '', alt: '' }]);
    expect(pictures.calls).not.toContain('check');
    // The next time starts afresh.
    pictures.storage = undefined;
    await button(page, 'Choose picture').click();
    await expect(button(page, 'Choose a file')).toBeVisible();
  });
}

test('leaving while it uploads ends the upload', async ({ page }) => {
  const { pictures, images } = await open(page);
  await page.getByRole('link', { name: 'History', exact: true }).click();
  await page.getByRole('link', { name: 'Content', exact: true }).click();
  await addBlock(page);
  const stored = gate();
  pictures.storage = stored.released;
  await give(page);
  await expect.poll(() => pictures.calls.length).toBe(2);
  const given = page.waitForEvent('requestfailed', (request) => request.method() === 'PUT');
  await page.goBack();
  await given;
  await expect(dialog(page)).toBeHidden();
  stored.release();
  await page.getByRole('link', { name: 'Content', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Steps', exact: true })).toBeVisible();
  await expect.poll(() => images()).toEqual([[{ url: '', alt: '' }], []]);
  expect(pictures.calls).not.toContain('check');
});

test('going back while it is checked closes the dialog, and the picture goes nowhere', async ({ page }) => {
  const { pictures, images } = await open(page);
  await page.getByRole('link', { name: 'History', exact: true }).click();
  await page.getByRole('link', { name: 'Content', exact: true }).click();
  await addBlock(page);
  const checked = gate();
  pictures.checking = checked.released;
  await give(page);
  await expect.poll(() => pictures.calls).toContain('check');
  await page.goBack();
  await expect(dialog(page)).toBeHidden();
  const answered = page.waitForResponse(/assets\/asset-1\/check/);
  checked.release();
  await answered;
  await page.getByRole('link', { name: 'Content', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Steps', exact: true })).toBeVisible();
  await expect.poll(() => images()).toEqual([[{ url: '', alt: '' }], []]);
});

for (const width of [390, 1280]) {
  test(`the picture dialog fits, also right to left, and has no accessibility problems at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const { pictures } = await open(page);
    await page.evaluate(() => (document.documentElement.dir = 'rtl'));
    await addBlock(page);
    const check = async (name: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const box = (await dialog(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(await dialog(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      const { violations } = await new AxeBuilder({ page }).include('app-picture-dialog').analyze();
      expect(violations.map(({ id, nodes }) => [id, ...nodes.map((node) => node.html)])).toEqual([]);
      await page.screenshot({ path: `test-results/picture-${name}-${width}.png` });
    };
    await check('choose');
    const stored = gate();
    pictures.storage = stored.released;
    pictures.lost = 1;
    await give(page, { ...boat, name: `${'a-very-long-file-name-'.repeat(8)}.png` });
    await expect(dialog(page).getByRole('progressbar')).toBeVisible();
    await check('uploading');
    stored.release();
    await expect(button(page, 'Try again')).toBeVisible();
    await check('failed');
    await button(page, 'Try again').click();
    await expect(alt(page)).toBeVisible();
    await check('describe');
  });
}

test('Enter held down on "Try again" presses nothing more', async ({ page }) => {
  const { pictures } = await open(page);
  await addBlock(page);
  pictures.lost = 1;
  await give(page);
  await expect(button(page, 'Try again')).toBeFocused();
  const stored = gate();
  pictures.storage = stored.released;
  await page.keyboard.down('Enter');
  await expect(dialog(page).getByRole('progressbar')).toBeVisible();
  await expect(button(page, 'Cancel')).toBeFocused();
  // The key repeats, later than a second press of a double press would be.
  await page.waitForTimeout(700);
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(dialog(page)).toBeVisible();
  stored.release();
  await expect(alt(page)).toBeFocused();
});

test('a picture block, added and described, shows in the live preview with its description', async ({ page }) => {
  const { images } = await open(page);
  const card = page.frameLocator('app-preview-frame iframe').locator('#fnara-overlay-root .card');
  await expect(card.locator('h2')).toHaveText('Welcome');
  await expect(card.locator('img')).toHaveCount(0);
  await addBlock(page);
  await give(page);
  await alt(page).fill('A red boat');
  await button(page, 'Add picture').click();
  await expect.poll(() => images()[0]).toEqual([{ url: address, alt: 'A red boat' }]);
  await expect(card.getByRole('img', { name: 'A red boat' })).toHaveAttribute('src', address);
});
