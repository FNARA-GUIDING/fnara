import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { Backend, at, guide, guides, overview, tidemark } from './backend';

const id = (n: number) => `00000000-0000-0000-0000-0000000000a${n}`;
const part = (n: number, name: string, people: number, more = {}) => ({ id: `p${n}`, name, people, ...more });
const totals = { seen: { now: 200, before: 100 }, completed: { now: 90, before: 50 }, closed: { now: 30, before: 40 } };
const none = { now: 0, before: 0 };

const tour = { type: 'tour', ...totals, steps: [part(1, 'Welcome', 200, { lost: 0 }), part(2, 'Open the menu', 120, { lost: 12 }), part(3, 'Done', 90, { lost: 0 })] };
const checklist = { type: 'checklist', ...totals, items: [part(1, 'Invite a teammate', 150), part(2, 'Make a project', 90)] };
const survey = {
  type: 'survey',
  ...totals,
  questions: [
    part(1, 'Would you recommend us?', 10, { type: 'nps', score: 30, promoters: 5, passives: 3, detractors: 2, counts: [1, 0, 0, 0, 0, 0, 1, 2, 1, 3, 2] }),
    part(2, 'How easy was it?', 8, { type: 'rating', average: 4.3, counts: [0, 0, 1, 4, 3] }),
    part(3, 'What do you use?', 5, { type: 'multiple_choice', options: [part(1, 'Calendar', 5), part(2, 'Reports', 2)] }),
    part(4, 'Anything else?', 3, { type: 'text' }),
  ],
};
const center = {
  type: 'resource_center',
  ...totals,
  // The same guide in two sections.
  items: [part(1, 'Welcome tour', 80, { sectionId: 'a' }), part(1, 'Welcome tour', 20, { sectionId: 'b' })],
};
const reply = (n: number, more = {}) => ({
  id: `r${n}`,
  person: { id: id(n), externalId: `u-${n}` as string | null },
  startedAt: '2026-12-20T10:00:00.000Z',
  completedAt: '2026-12-20T10:01:00.000Z' as string | null,
  answers: [{ questionId: 'p1', question: 'Would you recommend us?', answer: '9' }],
  ...more,
});

const busy = (days: number) => overview(days, { active: { now: 5480, before: 5000 }, reached: { now: 400, before: 400 }, completed: { now: 192, before: 200 } }, [[10, 2], [40, 12], [25, 9]]);

/** `overview` and `results` answer the period that is asked for. */
class ResultsBackend extends Backend {
  overview: (days: number) => object = busy;
  results: object = tour;
  known = 1;
  readonly periods: string[] = [];

  override async signIn(page: Page): Promise<this> {
    await super.signIn(page);
    this.guides = guides();
    await page.route(/\/v1\/projects\/[^/]+\/(overview|people\/search|guides\/[^/]+\/(results|replies(\.csv)?))(\?|$)/, (route) => {
      const { pathname, searchParams } = new URL(route.request().url());
      if (this.down) return route.abort();
      if (pathname.endsWith('/search')) return route.fulfill({ json: { people: [], pageSize: 50, counts: { all: this.known, new: 0, active: 0, inactive: 0 } } });
      if (pathname.endsWith('.csv')) return route.fulfill({ body: '\uFEFFPerson\r\nu-1\r\n', contentType: 'text/csv; charset=utf-8' });
      if (pathname.endsWith('/replies')) {
        return route.fulfill({
          json: searchParams.get('after')
            ? { replies: [reply(3, { person: { id: id(3), externalId: null }, completedAt: null })], next: null }
            : { replies: [reply(1), reply(2)], next: '1_00000000-0000-0000-0000-000000000001' },
        });
      }
      const days = searchParams.get('days')!;
      this.periods.push(days);
      return route.fulfill({ json: pathname.endsWith('/overview') ? this.overview(Number(days)) : { days: Number(days), ...this.results } });
    });
    return this;
  }
}

const open = async (page: Page, path = 'overview', change: Partial<ResultsBackend> = {}) => {
  const backend = await new ResultsBackend().signIn(page);
  Object.assign(backend, change);
  await page.goto(at(tidemark, path));
  return backend;
};
const stat = (page: Page, label: string) => page.locator('app-stats dl > div').filter({ has: page.getByText(label, { exact: true }) });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('the overview shows the four figures of the API', async ({ page }) => {
  await open(page, 'overview');
  await expect(stat(page, 'Active users')).toContainText('5,480');
  await expect(stat(page, 'Active users')).toContainText('10% more than before');
  await expect(stat(page, 'Saw a guide')).toContainText('400');
  await expect(stat(page, 'Saw a guide')).toContainText('Same as before');
  await expect(stat(page, 'Completed one')).toContainText('48%');
  await expect(stat(page, 'Completed one')).toContainText('2 points less than before');
  // Not the one that starts later, nor the paused one.
  await expect(stat(page, 'Live guides')).toContainText('3');
  await expect(stat(page, 'Live guides')).toContainText('1 with changes to publish');
  await expect(page.getByRole('heading', { name: 'Set up Fnara' })).toHaveCount(0);
});

test('the chart is read by keyboard and pointer, and as a table', async ({ page }) => {
  await open(page, 'overview?days=7');
  const chart = page.getByRole('slider', { name: 'People per day' });
  await chart.focus();
  await expect(chart).toHaveAttribute('aria-valuetext', /: 25 people saw a guide, 9 completed one$/);
  await page.keyboard.press('ArrowLeft');
  await expect(chart).toHaveAttribute('aria-valuetext', /: 40 people saw a guide, 12 completed one$/);
  await expect(page.getByTestId('day')).toContainText('40 saw a guide');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowLeft');
  await expect(chart).toHaveAttribute('aria-valuenow', '0');
  await chart.blur();
  await expect(page.getByTestId('day')).toHaveCount(0);
  const box = (await chart.boundingBox())!;
  await page.mouse.move(box.x + box.width - 1, box.y + 50);
  await expect(page.getByTestId('day')).toContainText('25 saw a guide');
  // The lines differ without color.
  await expect(chart.locator('polyline').nth(0)).not.toHaveAttribute('stroke-dasharray');
  await expect(chart.locator('polyline').nth(1)).toHaveAttribute('stroke-dasharray', '6 4');

  await button(page, 'Show as table: People per day').click();
  const rows = page.locator('tbody tr');
  await expect(rows).toHaveCount(7);
  await expect(rows.nth(1).getByRole('cell')).toHaveText(['40', '12']);
  await button(page, 'Show as chart: People per day').click();
  await expect(chart).toBeVisible();
});

test('the period is asked for, and stays in the address', async ({ page }) => {
  const backend = await open(page, 'overview');
  await button(page, '7 days').click();
  await expect(page).toHaveURL(/\?days=7$/);
  await expect(page.getByText('The last 7 days, compared with the 7 days before.')).toBeVisible();
  await page.reload();
  await expect(button(page, '7 days')).toHaveAttribute('aria-pressed', 'true');
  await button(page, '30 days').click();
  await expect(page).toHaveURL(at(tidemark));
  await expect.poll(() => backend.periods).toEqual(['30', '7', '7', '30']);
  await page.goto(at(tidemark, 'overview?days=8'));
  await expect(button(page, '30 days')).toHaveAttribute('aria-pressed', 'true');
});

test('what needs a look leads to the place to fix it', async ({ page }) => {
  const missing = (n: number) => ({ guideId: id(1), guideName: 'Welcome to Tidemark', type: 'missing_element', part: { id: `s${n}`, name: `Step ${n}` }, people: n });
  const needsLook = [missing(12), ...[5, 4, 3].map(missing), { guideId: id(4), guideName: 'Help center', type: 'no_views' }, { guideId: id(2), guideName: 'Get started', type: 'outdated_translation', languages: ['fr'] }];
  await open(page, 'overview', { overview: (days) => ({ ...busy(days), needsLook }) });
  await expect(page.getByText('The element for “Step 12” was not on the page for 12 people.')).toBeVisible();
  await expect(page.getByText('The text changed after it was translated to French.')).toHaveCount(0);
  await button(page, 'Show 1 more').click();
  await expect(page.getByRole('link', { name: 'Update the translation: Get started' })).toHaveAttribute('href', at(tidemark, `guides/${id(2)}/languages`));
  await expect(page.getByRole('link', { name: 'Choose the element again: Welcome to Tidemark' }).first()).toHaveAttribute('href', at(tidemark, `guides/${id(1)}`));
  await page.getByRole('link', { name: 'Check the audience: Help center' }).click();
  await expect(page).toHaveURL(at(tidemark, `guides/${id(4)}/audience`));
});

test('a new workspace sees what to set up, until it is done', async ({ page }) => {
  const backend = await open(page, 'overview', { overview: (days) => overview(days), known: 0, guides: [guide(1, 'Draft', 'tour', { stage: 'draft' })] });
  await expect(page.getByText('2 of 4 done')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Get the snippet' })).toHaveAttribute('href', at(tidemark, 'install'));
  await expect(page.getByRole('link', { name: 'See your drafts' })).toHaveAttribute('href', at(tidemark, 'guides?show=draft'));
  await expect(page.getByRole('heading', { name: 'Nobody saw a guide in the last 30 days' })).toBeVisible();
  await expect(stat(page, 'Completed one')).toContainText('None');
  backend.known = 1;
  backend.guides = guides();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Nobody saw a guide in the last 30 days' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Set up Fnara' })).toHaveCount(0);
});

test('the overview can be loaded again after a failure', async ({ page }) => {
  const backend = await open(page, 'overview');
  await expect(stat(page, 'Active users')).toBeVisible();
  backend.down = true;
  await button(page, '90 days').click();
  await expect(page.getByRole('alert')).toContainText('We could not reach the server.');
  backend.down = false;
  await button(page, 'Try again').click();
  await expect(page.getByText('The last 90 days')).toBeVisible();
});

test('a tour shows how far people got, and where the element was missing', async ({ page }) => {
  await open(page, `guides/${id(1)}/results`);
  await expect(stat(page, 'Saw it')).toContainText('200');
  await expect(stat(page, 'Saw it')).toContainText('100% more than before');
  await expect(stat(page, 'Completed it')).toContainText('90');
  await expect(stat(page, 'Completion')).toContainText('45%');
  await expect(stat(page, 'Closed it')).toContainText('25% less than before');
  const steps = page.locator('app-bars li');
  await expect(steps).toHaveCount(3);
  await expect(steps.nth(1)).toContainText('Open the menu');
  await expect(steps.nth(1)).toContainText('120');
  await expect(steps.nth(1)).toContainText('60%');
  await expect(steps.nth(1)).toContainText('Its element was not on the page for 12 people.');
  await expect(page.getByTestId('bar').nth(1)).toHaveAttribute('style', /width: 60%/);
  await button(page, 'Show as table: Steps').click();
  await expect(page.locator('tbody tr').nth(2).getByRole('cell')).toHaveText(['90', '45%']);
});

test('a survey shows scores, counts and replies', async ({ page }) => {
  await open(page, `guides/${id(3)}/results`, { results: survey });
  const question = (name: string) => page.locator('app-panel').filter({ has: page.getByRole('heading', { name, exact: true }) });
  await expect(question('Would you recommend us?').first()).toContainText('30');
  await expect(question('Would you recommend us?').first()).toContainText('Promoters (9 and 10)');
  await expect(question('How easy was it?').first()).toContainText('Average, from 1 to 5');
  await expect(question('What do you use?').first()).toContainText('They could choose several');
  await expect(question('Anything else?').first()).toContainText('3 people answered.');

  const replies = question('All replies').locator('li');
  await expect(replies).toHaveCount(2);
  await button(page, 'Show more replies').click();
  await expect(replies).toHaveCount(3);
  await expect(replies.nth(2)).toContainText('Visitor who is not signed in');
  await expect(replies.nth(2)).toContainText('stopped before the end');
  await expect(button(page, 'Show more replies')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'u-1' })).toHaveAttribute('href', at(tidemark, `users/${id(1)}`));
  const downloading = page.waitForEvent('download');
  await button(page, 'Export CSV').click();
  expect((await downloading).suggestedFilename()).toBe('replies.csv');
});

test('a resource center has no completion, and lists a guide once for each section', async ({ page }) => {
  await open(page, `guides/${id(4)}/results`, { results: center });
  await expect(page.locator('app-bars li')).toHaveCount(2);
  await expect(stat(page, 'Completion')).toHaveCount(0);
});

test('without numbers, the tab says when they come', async ({ page }) => {
  const empty = { seen: none, completed: none, closed: none };
  const backend = await open(page, `guides/${id(6)}/results`, { results: { type: 'hotspot', ...empty, hotspots: [part(1, 'Calendar', 0, { lost: 0 })] } });
  await expect(page.getByRole('heading', { name: 'Nobody saw this guide in the last 30 days' })).toBeVisible();
  await expect(page.getByText('after you publish this guide')).toBeVisible();
  // Nobody can see a guide whose element is never there: that is not "no numbers".
  backend.results = { type: 'hotspot', ...empty, hotspots: [part(1, 'Calendar', 0, { lost: 7 })] };
  await page.reload();
  await expect(page.getByText('Its element was not on the page for 7 people.')).toBeVisible();
});

const looks = [{ guideId: id(1), guideName: 'Welcome to Tidemark', type: 'missing_element', part: { id: 's', name: 'Open the menu' }, people: 12 }];
const SCREENS: [string, string, Partial<ResultsBackend>][] = [
  ['overview', 'overview', { overview: (days) => ({ ...busy(days), needsLook: looks }) }],
  ['a new overview', 'overview', { overview: (days) => overview(days), known: 0 }],
  ['tour results', `guides/${id(1)}/results`, {}],
  ['checklist results', `guides/${id(2)}/results`, { results: checklist }],
  ['survey results', `guides/${id(3)}/results`, { results: survey }],
];
for (const width of [390, 1280]) {
  for (const [name, path, change] of SCREENS) {
    test(`${name} fits and has no accessibility problems at ${width} px, as charts and as tables`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, path, change);
      await expect(page.locator('app-stats')).toBeVisible();
      for (const view of ['charts', 'tables']) {
        if (view === 'tables') {
          const toggles = await page.getByRole('button', { name: /^Show as table/ }).evaluateAll((buttons) => buttons.map((toggle) => toggle.getAttribute('aria-label')!));
          for (const toggle of toggles) await button(page, toggle).click();
          await expect(page.getByRole('button', { name: /^Show as table/ })).toHaveCount(0);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.map((found) => [found.id, ...found.nodes.map((node) => node.html)])).toEqual([]);
      }
    });
  }
}
