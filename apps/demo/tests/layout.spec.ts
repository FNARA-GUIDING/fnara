// Where guides are drawn when several share the page. Each file of the SDK adds the shared styles again when it first
// draws something, after the styles of the guides that are there already.
import fixture from '@fnara/contracts/fixtures/release.json' with { type: 'json' };
import type { AnnouncementContent, Block, Flow, Release } from '@fnara/contracts';
import { expect, test, type Locator, type Page } from '@playwright/test';

const release = fixture as Release;

function flowOf<T extends Flow['type']>(type: T) {
  return release.flows.find((flow): flow is Extract<Flow, { type: T }> => flow.type === type)!;
}

/** A flow of the example, started by itself or by hand, on every page and for everyone. */
function ready<F extends Flow>(flow: F, trigger: 'page_load' | 'manual', content: Partial<F['content']> = {}): F {
  const targeting = { ...flow.targeting, pages: [], people: { match: 'all', rules: [] }, trigger: { type: trigger }, delaySeconds: 0, repeat: 'until' };
  delete targeting.startsAt;
  delete targeting.endsAt;
  return { ...flow, targeting, content: { ...flow.content, ...content } } as F;
}

const blocks: Block[] = [
  { type: 'heading', id: 'title', text: 'Planned work' },
  { type: 'text', id: 'body', text: 'We are away on Sunday.' },
];
const modal: AnnouncementContent = { format: 'modal', size: 'medium', dismissible: true, blocks };
const banner: AnnouncementContent = { format: 'banner', position: 'top', mode: 'over', color: 'info', dismissible: true, blocks: [blocks[1]!] };
const announcement = (trigger: 'page_load' | 'manual', content: AnnouncementContent) => {
  const flow = ready(flowOf('announcement'), trigger);
  return { ...flow, content };
};
const hotspot = (trigger: 'page_load' | 'manual') =>
  ready(flowOf('hotspot'), trigger, {
    hotspots: [{ id: 'new', element: { selectors: [{ kind: 'testid', value: 'new-project' }], grade: 'stable' }, style: 'dot', side: 'bottom', openOn: 'click', keepAfterOpen: true, blocks }],
  });

async function open(page: Page, flows: Flow[], path = '/projects', languages = release.languages) {
  await page.route('**/release.json*', (route) => route.fulfill({ json: { ...release, languages, frequency: {}, flows }, headers: { 'access-control-allow-origin': '*' } }));
  await page.goto(path);
}

const start = (page: Page, id: string) => page.evaluate((flow) => (window as unknown as { Fnara: { start(id: string): void } }).Fnara.start(flow), id);

const overlay = (page: Page) => page.locator('#fnara-overlay-root');
const surveyCard = (page: Page) => overlay(page).locator('.survey');
const launcher = (page: Page, corner: string) => overlay(page).locator(`[data-corner="${corner}"] > button`);

/** How far the survey is from the bottom, and from the side where a line ends. */
async function corner(page: Page, path: string) {
  const box = (await surveyCard(page).boundingBox())!;
  const { width, height } = page.viewportSize()!;
  return [path === '/ar' ? box.x : width - box.x - box.width, height - box.y - box.height, box.width].map(Math.round);
}

const beside: { name: string; flow: (trigger: 'page_load' | 'manual') => Flow; shown: (page: Page) => Locator }[] = [
  { name: 'a checklist', flow: (trigger) => ready(flowOf('checklist'), trigger), shown: (page) => launcher(page, 'bottom-right') },
  { name: 'hotspots', flow: hotspot, shown: (page) => overlay(page).locator('.beacon') },
  { name: 'the resource center', flow: (trigger) => ready(flowOf('resource_center'), trigger), shown: (page) => launcher(page, 'bottom-right') },
];

for (const path of ['/projects', '/ar']) {
  for (const other of beside) {
    for (const first of ['the survey', other.name]) {
      test(`a survey stays in its corner beside ${other.name} on ${path}, ${first} first`, async ({ page }) => {
        const isFirst = first === 'the survey';
        const survey = ready(flowOf('survey'), isFirst ? 'page_load' : 'manual');
        const guide = other.flow(isFirst ? 'manual' : 'page_load');
        await open(page, [survey, guide], path);
        await expect(isFirst ? surveyCard(page) : other.shown(page)).toBeVisible();
        await start(page, isFirst ? guide.id : survey.id);
        await expect(other.shown(page)).toBeVisible();
        await expect(surveyCard(page)).toBeVisible();
        expect(await corner(page, path)).toEqual([16, 16, 400]);
      });
    }
  }
}

for (const path of ['/projects', '/ar']) {
  for (const other of beside) {
    test(`a message stays in the center when ${other.name} comes on ${path}`, async ({ page }) => {
      const message = announcement('page_load', modal);
      const guide = other.flow('manual');
      await open(page, [message, guide], path);
      const card = overlay(page).locator('.modal');
      await expect(card).toBeVisible();
      await start(page, guide.id);
      await expect(other.shown(page)).toBeAttached();
      const box = (await card.boundingBox())!;
      const { width, height } = page.viewportSize()!;
      expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(1);
      expect(Math.abs(box.y + box.height / 2 - height / 2)).toBeLessThan(1);
    });
  }

  test(`the open resource center stays in the window when another guide comes on ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 560 });
    const center = ready(flowOf('resource_center'), 'page_load', { tabs: false });
    const list = ready(flowOf('checklist'), 'manual');
    const tour = ready(flowOf('tour'), 'manual');
    await open(page, [center, list, tour, hotspot('manual')], path);
    await launcher(page, 'bottom-right').click();
    const panel = overlay(page).locator('.panel');
    await expect(panel).toBeVisible();
    await start(page, hotspot('manual').id);
    await expect(overlay(page).locator('.beacon')).toBeAttached();
    await expect(panel).toBeInViewport({ ratio: 1 });
  });
}

/** Where the text of a line begins: its left edge, or the right one when it runs from the right. */
const textStart = (line: Locator) =>
  line.evaluate((element) => {
    const range = document.createRange();
    range.setStart(element.firstChild!, 0);
    range.setEnd(element.firstChild!, 1);
    const box = range.getBoundingClientRect();
    return Math.round(getComputedStyle(element).direction === 'rtl' ? box.right : box.left);
  });

const tour = () =>
  ready(flowOf('tour'), 'page_load', {
    steps: [{ id: 'news', placement: 'center', size: 'medium', dim: true, advance: { type: 'button' }, onMissing: 'wait', blocks }],
  });

/** Every kind of guide that draws blocks, and how to get its card on the page. */
const written: { name: string; flow: () => Flow; card: (page: Page) => Promise<Locator> }[] = [
  { name: 'a message', flow: () => announcement('page_load', modal), card: async (page) => overlay(page).locator('.modal') },
  { name: 'a tour', flow: tour, card: async (page) => overlay(page).getByRole('dialog') },
  {
    name: 'a tip',
    flow: () => hotspot('page_load'),
    card: async (page) => {
      await overlay(page).locator('.beacon').click();
      return overlay(page).locator('.tip');
    },
  },
];

/** A site in French: the guides are not translated, but read the same way. */
const inFrench = (page: Page) => page.addInitScript(() => addEventListener('DOMContentLoaded', () => (document.documentElement.lang = 'fr')));

for (const guide of written) {
  for (const site of ['its main language', 'another language that reads the same way']) {
    test(`the heading of ${guide.name} lines up with the text on a site in ${site}`, async ({ page }) => {
      if (site !== 'its main language') await inFrench(page);
      await open(page, [guide.flow()]);
      const card = await guide.card(page);
      const heading = card.getByRole('heading', { name: 'Planned work' });
      await expect(heading).toBeVisible();
      await expect(card).toHaveCSS('opacity', '1');
      expect(await textStart(heading)).toBe(await textStart(card.getByText('We are away on Sunday.')));
    });
  }

  test(`the heading of ${guide.name} leaves room for the close button on a page that reads the other way`, async ({ page }) => {
    await open(page, [guide.flow()], '/ar');
    const card = await guide.card(page);
    const heading = card.getByRole('heading', { name: 'Planned work' });
    await expect(heading).toBeVisible();
    await expect(card).toHaveCSS('opacity', '1');
    // The button is at the left here, where this line begins.
    const button = (await card.getByRole('button', { name: 'إغلاق' }).boundingBox())!;
    expect(await textStart(heading)).toBeGreaterThanOrEqual(button.x + button.width);
  });
}

test('the text of a banner has no room for a close button of its own, in its main language', async ({ page }) => {
  await open(page, [announcement('page_load', banner)]);
  const line = page.locator('#fnara-banner-root p');
  await expect(line).toHaveCSS('padding-left', '0px');
  await expect(line).toHaveCSS('padding-right', '0px');
});

/** In a panel the close button is above the title, which leaves room for it already. */
for (const path of ['/projects', '/ar']) {
  test(`the title of the resource center has no room of its own after another guide came, on ${path}`, async ({ page }) => {
    const center = ready(flowOf('resource_center'), 'page_load');
    await open(page, [center, hotspot('manual')], path);
    await launcher(page, 'bottom-right').click();
    const title = overlay(page).locator('.panel h2');
    await expect(title).toBeVisible();
    await start(page, hotspot('manual').id);
    await expect(overlay(page).locator('.beacon')).toBeAttached();
    await expect(title).toHaveCSS('padding-left', '0px');
    await expect(title).toHaveCSS('padding-right', '0px');
  });
}

const phone = { width: 320, height: 568 };
const sizes = [{ on: 'a desktop', viewport: { width: 1280, height: 720 } }, { on: 'a phone', viewport: phone }];
const LONG = 'How likely are you to recommend this product to a friend or to someone you work with, given all you saw so far?';

test('a survey with long content stays in the window of a phone when another guide comes', async ({ page }) => {
  await page.setViewportSize(phone);
  const example = flowOf('survey').content.questions[0]!;
  const survey = ready(flowOf('survey'), 'page_load', { questions: [{ ...example, title: LONG, text: `${LONG} ${LONG}` }] });
  await open(page, [survey, hotspot('manual')]);
  await expect(surveyCard(page)).toBeVisible();
  await start(page, hotspot('manual').id);
  await expect(overlay(page).locator('.beacon')).toBeAttached();
  await expect(surveyCard(page)).toBeInViewport({ ratio: 1 });
  const box = (await surveyCard(page).boundingBox())!;
  expect([box.x, phone.width - box.x - box.width, phone.height - box.y - box.height].map(Math.round)).toEqual([16, 16, 16]);
});

/** No part of the text is under the close button. */
async function expectClear(line: Locator, close: Locator) {
  await expect(line).toBeVisible();
  const button = (await close.boundingBox())!;
  const lines = await line.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return [...range.getClientRects()].map(({ left, right, top, bottom }) => ({ left, right, top, bottom }));
  });
  expect(lines.length).toBeGreaterThan(0);
  const under = lines.filter((box) => box.right > button.x && box.left < button.x + button.width && box.bottom > button.y && box.top < button.y + button.height);
  expect(under).toEqual([]);
}

/** A page that reads from the right with guides written from the left, and the other way round. */
const mirrored = [
  { on: 'an Arabic page', path: '/ar', languages: release.languages, close: 'إغلاق', title: LONG },
  {
    on: 'an English page of a site written in Arabic',
    path: '/projects',
    languages: { main: { code: 'ar', direction: 'rtl' }, translations: [{ code: 'en', direction: 'ltr', texts: {} }] } as Release['languages'],
    close: 'Close',
    title: 'ما مدى احتمال أن توصي بهذا المنتج لصديق أو لزميل في العمل بعد كل ما رأيته فيه حتى هذه اللحظة من استخدامك له؟',
  },
];

for (const { on, viewport } of sizes) {
  for (const site of mirrored) {
    for (const type of ['nps', 'text'] as const) {
      test(`a long title of a ${type} question is not under the close button on ${site.on}, on ${on}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        const example = flowOf('survey').content.questions.find((question) => question.type === type)!;
        const survey = ready(flowOf('survey'), 'page_load', { questions: [{ ...example, title: site.title }] });
        await open(page, [survey], site.path, site.languages);
        await expect(surveyCard(page)).toHaveCSS('opacity', '1');
        await expectClear(surveyCard(page).locator('.title'), surveyCard(page).getByRole('button', { name: site.close }));
      });
    }
  }
}

const PICTURE = 'https://cdn.example.com/wide.svg';
const firsts: { name: string; block: Block; selector: string; padding: string }[] = [
  { name: 'button', block: { type: 'button', id: 'go', label: 'Open the settings of your whole workspace now', style: 'primary', action: { type: 'close' } }, selector: 'button.button', padding: '4px 16px' },
  { name: 'picture', block: { type: 'image', id: 'wide', url: PICTURE, alt: 'A wide picture' }, selector: 'img', padding: '0px' },
];

for (const { on, viewport } of sizes) {
  for (const site of mirrored) {
    for (const first of firsts) {
      for (const guide of ['a message', 'a tip']) {
        test(`a first ${first.name} of ${guide} keeps its own padding on ${site.on}, on ${on}`, async ({ page }) => {
          await page.setViewportSize(viewport);
          await page.route(PICTURE, (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100"/>' }));
          const content: Block[] = [first.block, { type: 'text', id: 'body', text: `${LONG} ${LONG}` }];
          const flow =
            guide === 'a message'
              ? announcement('page_load', { ...modal, blocks: content })
              : ready(flowOf('hotspot'), 'page_load', { hotspots: [{ ...hotspot('page_load').content.hotspots[0]!, blocks: content }] });
          await open(page, [flow], site.path, site.languages);
          if (guide === 'a tip') await overlay(page).locator('.beacon').click();
          const element = overlay(page).getByRole('dialog').locator(first.selector).and(overlay(page).locator('[dir]'));
          await expect(element).toHaveCSS('padding', first.padding);
        });
      }
    }
  }
}

/** A button that is wider than what it opens. */
const WIDE = 'Everything you need to know to get started with your new workspace today';
const corners = ['bottom-left', 'bottom-right'] as const;
const openers = [
  { name: 'checklist', card: '.list', flow: (at: (typeof corners)[number]) => ready(flowOf('checklist'), 'page_load', { title: WIDE, corner: at }) },
  { name: 'resource center', card: '.panel', flow: (at: (typeof corners)[number]) => ready(flowOf('resource_center'), 'page_load', { button: { label: WIDE, corner: at } }) },
];

for (const path of ['/projects', '/ar']) {
  for (const at of corners) {
    for (const opener of openers) {
      test(`an open ${opener.name} stays at its side in the ${at} corner of ${path} when another guide comes`, async ({ page }) => {
        const flow = opener.flow(at);
        // Without translations: the Arabic title of the example is short.
        await open(page, [flow, hotspot('manual')], path, { ...release.languages, translations: [{ code: 'ar', direction: 'rtl', texts: {} }] });
        await launcher(page, at).click();
        const card = overlay(page).locator(opener.card);
        await expect(card).toBeVisible();
        await start(page, hotspot('manual').id);
        await expect(overlay(page).locator('.beacon')).toBeAttached();
        const [button, box] = [(await launcher(page, at).boundingBox())!, (await card.boundingBox())!];
        expect(button.width).toBeGreaterThan(box.width + 20);
        const side = (of: typeof box) => Math.round(at === 'bottom-left' ? of.x : of.x + of.width);
        expect(side(box)).toBe(side(button));
      });
    }
  }
}

/** What can be read or pressed under the close button, named by its text. */
const covered = (card: Locator) =>
  card.evaluate((element) => {
    const close = element.querySelector('.close')!.getBoundingClientRect();
    const body = element.querySelector('.body')!;
    const range = document.createRange();
    const texts = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    const found = [...body.querySelectorAll('button,input,textarea')].map((control) => [control.textContent, control.getBoundingClientRect()] as const);
    for (let text = texts.nextNode(); text; text = texts.nextNode()) {
      range.selectNodeContents(text);
      for (const box of range.getClientRects()) found.push([text.textContent!, box]);
    }
    // A picture that did not load shows its description, which is not a text node.
    for (const img of body.querySelectorAll('img')) {
      if (img.naturalWidth || !img.alt) continue;
      const { left, right, top, bottom } = img.getBoundingClientRect();
      const { paddingLeft, paddingRight } = getComputedStyle(img);
      found.push([img.alt, new DOMRect(left + parseFloat(paddingLeft), top, right - left - parseFloat(paddingLeft) - parseFloat(paddingRight), bottom - top)]);
    }
    return found
      .filter(([, box]) => box.right > close.left && box.left < close.right && box.bottom > close.top && box.top < close.bottom)
      .map(([text]) => text);
  });

const NO_PICTURE = 'https://cdn.example.com/gone.png';
const THIN = 'https://cdn.example.com/thin.svg';
/** One word, so that its first line is as wide as it can be. */
const wide: Block = { type: 'heading', id: 'wide', text: 'W'.repeat(60) };
const press = (id: string, label: string): Block => ({ type: 'button', id, label, style: 'primary', action: { type: 'close' } });
const picture = (url: string, alt = ''): Block => ({ type: 'image', id: 'picture', url, alt });
const line: Block = { type: 'divider', id: 'line' };

/** Everything a guide can begin with. A text cannot be empty, also not in a translation. A picture can be missing. */
const beginnings: { name: string; blocks: Block[] }[] = [
  { name: 'a heading', blocks: [wide] },
  { name: 'a text', blocks: [{ type: 'text', id: 'body', text: 'W'.repeat(200) }] },
  { name: 'a picture', blocks: [picture(PICTURE), wide] },
  { name: 'a thin picture', blocks: [picture(THIN), wide] },
  { name: 'a missing picture', blocks: [picture(NO_PICTURE), press('go', 'Go')] },
  { name: 'a missing picture with a long description', blocks: [picture(NO_PICTURE, 'What the picture shows, in many words. '.repeat(4))] },
  { name: 'a video', blocks: [{ type: 'video', id: 'video', url: 'https://youtu.be/M7lc1UVf-VE' }, wide] },
  { name: 'one button', blocks: [press('go', 'Go')] },
  { name: 'buttons that wrap', blocks: ['Open the settings of your workspace', 'Read what is new in this version', 'Later'].map((label, n) => press(`b${n}`, label)) },
  { name: 'a divider', blocks: [line, wide] },
  { name: 'several dividers', blocks: [line, { ...line, id: 'second' }, { ...line, id: 'third' }, press('go', 'Go')] },
];

/** The text with the page and against it, for both directions of the page. */
const arabic = (translations: string[]) =>
  ({ main: { code: 'ar', direction: 'rtl' }, translations: translations.map((code) => ({ code, direction: 'ltr', texts: {} })) }) as Release['languages'];
const directions = [
  { path: '/projects', languages: release.languages },
  { path: '/ar', languages: release.languages },
  { path: '/ar', languages: arabic([]) },
  { path: '/projects', languages: arabic(['en']) },
];

const holders: { name: string; flow: (content: Block[]) => Flow }[] = [
  { name: 'a message', flow: (content) => announcement('page_load', { ...modal, blocks: content }) },
  { name: 'a tour', flow: (content) => ready(flowOf('tour'), 'page_load', { steps: [{ id: 'news', placement: 'center', size: 'medium', dim: true, advance: { type: 'button' }, onMissing: 'wait', blocks: content }] }) },
  { name: 'a tip', flow: (content) => ready(flowOf('hotspot'), 'page_load', { hotspots: [{ ...hotspot('page_load').content.hotspots[0]!, blocks: content }] }) },
];

/** A survey begins with the title of a question, or with its thank-you. */
const question = (title: string) => ready(flowOf('survey'), 'page_load', { questions: [{ id: 'q', type: 'text', title, required: false }], thankYou: 'W'.repeat(200) });
const cases = [
  ...holders.flatMap((holder) => beginnings.map(({ name, blocks }) => ({ name: `${holder.name} that begins with ${name}`, flow: holder.flow(blocks) }))),
  { name: 'a survey question', flow: question('W'.repeat(60)) },
  { name: 'the thank-you of a survey', flow: question('Anything else?') },
];

for (const { name, flow } of cases) {
  test(`nothing of ${name} is under the close button`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // Each round starts as a first visit.
    await page.addInitScript(() => (localStorage.clear(), sessionStorage.clear()));
    await page.route(PICTURE, (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100"/>' }));
    await page.route(THIN, (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="4"/>' }));
    await page.route(NO_PICTURE, (route) => route.fulfill({ status: 404, body: '' }));
    await page.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '' }));
    let languages = release.languages;
    await page.route('**/release.json*', (route) => route.fulfill({ json: { ...release, languages, frequency: {}, flows: [flow] }, headers: { 'access-control-allow-origin': '*' } }));
    for (const [n, direction] of directions.entries()) {
      languages = direction.languages;
      await page.setViewportSize(sizes[0]!.viewport);
      await page.goto(direction.path);
      if (flow.type === 'hotspot') await overlay(page).locator('.beacon').click();
      const card = overlay(page).getByRole('dialog');
      if (name === 'the thank-you of a survey') await card.locator('button[type=submit]').click();
      await expect(card.locator('.close')).toBeVisible();
      await expect.poll(() => card.evaluate((element) => [...element.querySelectorAll('img')].every((img) => img.complete))).toBe(true);
      // The open card follows the size of the window.
      for (const { viewport } of sizes) {
        await page.setViewportSize(viewport);
        await expect.poll(async () => (await card.boundingBox())!.width).toBeLessThanOrEqual(viewport.width);
        expect.soft(await covered(card), `${viewport.width}px, direction ${n}`).toEqual([]);
      }
    }
  });
}

/** The same as above, where a long heading and text take several lines. */
for (const guide of written) {
  test(`a long heading of ${guide.name} lines up with the text on a phone`, async ({ page }) => {
    await page.setViewportSize(phone);
    const content: Block[] = [{ type: 'heading', id: 'title', text: LONG }, { type: 'text', id: 'body', text: `${LONG} ${LONG}` }];
    const flow =
      guide.name === 'a message'
        ? announcement('page_load', { ...modal, blocks: content })
        : guide.name === 'a tour'
          ? ready(flowOf('tour'), 'page_load', { steps: [{ id: 'news', placement: 'center', size: 'medium', dim: true, advance: { type: 'button' }, onMissing: 'wait', blocks: content }] })
          : ready(flowOf('hotspot'), 'page_load', { hotspots: [{ ...hotspot('page_load').content.hotspots[0]!, blocks: content }] });
    await open(page, [flow]);
    const card = await guide.card(page);
    await expect(card).toHaveCSS('opacity', '1');
    expect(await textStart(card.getByRole('heading'))).toBe(await textStart(card.getByText(`${LONG} ${LONG}`)));
  });
}
