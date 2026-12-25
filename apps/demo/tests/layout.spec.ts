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

async function open(page: Page, flows: Flow[], path = '/projects') {
  await page.route('**/release.json*', (route) => route.fulfill({ json: { ...release, frequency: {}, flows }, headers: { 'access-control-allow-origin': '*' } }));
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
  { name: 'a banner', flow: (trigger) => announcement(trigger, banner), shown: (page) => page.locator('#fnara-banner-root .banner') },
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
  for (const other of beside.slice(0, 3)) {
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
