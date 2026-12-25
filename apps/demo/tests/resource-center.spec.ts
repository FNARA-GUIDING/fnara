import AxeBuilder from '@axe-core/playwright';
import fixture from '@fnara/contracts/fixtures/release.json' with { type: 'json' };
import type { ChecklistFlow, ProductUpdate, Release, ResourceCenterFlow, ResourceSection } from '@fnara/contracts';
import { expect, test, type Page } from '@playwright/test';

const release = fixture as Release;
const center = release.flows.find((flow): flow is ResourceCenterFlow => flow.type === 'resource_center')!;
const list = release.flows.find((flow): flow is ChecklistFlow => flow.type === 'checklist')!;
const tour = release.flows.find((flow) => flow.type === 'tour')!;
const contactBy = (action: Extract<ResourceSection, { type: 'contact' }>['action']): ResourceSection => ({ type: 'contact', id: 'contact', title: 'Contact', buttonLabel: 'Chat with us', action });

const overlay = (page: Page) => page.locator('#fnara-overlay-root');
const help = (page: Page) => overlay(page).getByRole('button', { name: 'Help', exact: true });
const panel = (page: Page) => overlay(page).getByRole('dialog', { name: 'Help center' });
const tab = (page: Page, name: string) => panel(page).getByRole('tab', { name });
const start = (page: Page, id: string) => page.evaluate((flow) => (window as unknown as { Fnara: { start(id: string): void } }).Fnara.start(flow), id);
const panelFileRan = (page: Page) => page.evaluate(() => 'resource_panel' in ((window as { FnaraParts?: object }).FnaraParts ?? {}));

const input = (page: Page) => panel(page).getByRole('searchbox', { name: 'Search' });
const heading = (page: Page, name: string) => panel(page).getByRole('heading', { name, exact: true });
/** Published so many days ago. The dates in the example do not move with the clock. */
const update = (id: string, daysAgo: number, more: Partial<ProductUpdate> = {}): ProductUpdate => ({
  ...release.updates[0]!,
  id,
  title: `Update ${id}`,
  publishAt: new Date(Date.now() - daysAgo * 24 * 3_600_000).toISOString(),
  ...more,
});
/** What the stand-in API got. */
const received = async (page: Page, baseURL: string, path: string) =>
  ((await (await page.request.get(`${baseURL.replace('localhost', '127.0.0.1')}/received`)).json()) as { path: string; body: Record<string, unknown> & { person: { id: string }; events?: { type: string; articleId?: string }[] } }[]).filter((one) => one.path === path);

/** The example resource center. The tour and the checklist only start when something asks for them. */
async function open(page: Page, { path = '/projects', content = {}, checklist = 'manual', updates = [] }: { path?: string; updates?: ProductUpdate[]; content?: Partial<ResourceCenterFlow['content']>; checklist?: 'manual' | 'page_load' } = {}) {
  const flows = [
    { ...tour, targeting: { ...tour.targeting, trigger: { type: 'manual' } } },
    { ...list, targeting: { ...list.targeting, trigger: { type: checklist } } },
    { ...center, content: { ...center.content, ...content } },
  ];
  await page.route('**/release.json*', (route) => {
    // The example names a server that is not there. `server.mjs` has these files.
    const body = JSON.stringify({ ...release, flows, updates }).replaceAll('https://cdn.example.com/articles/', `${new URL(route.request().url()).origin}/articles/`);
    return route.fulfill({ body, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } });
  });
  // The picture of the example is not on a real server either.
  await page.route('https://cdn.example.com/assets/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="320"><rect width="640" height="320" fill="#223"/></svg>' }),
  );
  await page.goto(path);
}

test('the panel is loaded when the button is pressed, and again after it failed', async ({ page }) => {
  await open(page);
  await expect(help(page)).toHaveAttribute('aria-expanded', 'false');
  expect(await panelFileRan(page)).toBe(false);
  await page.route('**/fnara-resource-panel.js', (route) => route.abort(), { times: 1 });
  await help(page).click();
  await expect(help(page)).not.toHaveAttribute('aria-busy');
  await expect(panel(page)).toHaveCount(0);
  await help(page).click();
  await expect(panel(page)).toBeFocused();
  await expect(help(page)).toHaveAttribute('aria-expanded', 'true');
  await help(page).click();
  await expect(panel(page)).toHaveCount(0);
});

test('a guide starts from it, and a paused one is not in it', async ({ page }) => {
  await open(page, { path: '/home' });
  await help(page).click();
  // The survey is not in this release.
  await expect(panel(page).getByRole('listitem')).toHaveCount(1);
  await panel(page).getByRole('button', { name: 'Take the tour' }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(overlay(page).getByRole('dialog', { name: 'Welcome to User Guider' })).toBeVisible();
});

test('sections without anything to show are left out, and one alone has no tabs', async ({ page }) => {
  const sections = center.content.sections.filter(({ type }) => type !== 'checklist' && type !== 'flows' && type !== 'contact' && type !== 'articles');
  await open(page, { content: { sections } });
  await help(page).click();
  await expect(panel(page).getByRole('tab')).toHaveCount(0);
  await expect(panel(page).getByRole('heading', { level: 3 })).toHaveText(['Links']);
});

test('without anything to show there is no button', async ({ page }) => {
  await open(page, { content: { sections: [{ type: 'flows', id: 'a', title: 'A', items: [{ id: 'x', flowId: 'paused', title: 'X' }] }] } });
  await page.waitForTimeout(500);
  await expect(overlay(page)).toHaveCount(0);
});

test('says how far the checklist is, also while it is open, and opens it', async ({ page }) => {
  await open(page, { path: '/settings/team' });
  await help(page).click();
  await tab(page, 'First tasks').click();
  const line = panel(page).getByRole('button', { name: /Get started/ });
  await expect(line).toContainText('0 of 4 done');
  await page.getByRole('button', { name: 'Invite a teammate' }).click();
  await expect(line).toContainText('1 of 4 done');
  await line.click();
  await expect(panel(page)).toHaveCount(0);
  await expect(overlay(page).getByRole('dialog', { name: 'Get started' })).toBeFocused();
});

test('brings back a checklist that the person hid', async ({ page }) => {
  await open(page, { checklist: 'page_load' });
  const checklist = overlay(page).getByRole('dialog', { name: 'Get started' });
  await overlay(page).getByRole('button', { name: /^Get started/ }).click();
  await checklist.getByRole('button', { name: 'Hide this list' }).click();
  await expect(checklist).toHaveCount(0);
  await help(page).click();
  await tab(page, 'First tasks').click();
  await panel(page).getByRole('button', { name: /Get started/ }).click();
  await expect(checklist).toBeVisible();
});

test('its button is the lowest in the corner, and its panel lies over the checklist', async ({ page }) => {
  await open(page, { checklist: 'page_load' });
  const launcher = overlay(page).getByRole('button', { name: /^Get started/ });
  await expect(help(page)).toBeVisible();
  await expect(launcher).toBeVisible();
  const bottom = page.viewportSize()!.height;
  await expect.poll(async () => { const { y, height } = (await help(page).boundingBox())!; return Math.round(bottom - y - height); }).toBe(16);
  await expect.poll(async () => { const { y, height } = (await launcher.boundingBox())!; return y + height < (await help(page).boundingBox())!.y; }).toBe(true);
  await help(page).click();
  // Playwright refuses to click what is covered.
  await tab(page, 'Links').click();
  await expect(panel(page)).toBeInViewport({ ratio: 1 });
  const covered = await launcher.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    const top = (element.getRootNode() as ShadowRoot).elementFromPoint(x + width / 2, y + height / 2);
    return !!top?.closest('.panel');
  });
  expect(covered).toBe(true);
});

test('links are links', async ({ page }) => {
  await page.context().route('https://status.example.com/**', (route) => route.fulfill({ body: 'All fine' }));
  await open(page);
  await help(page).click();
  await tab(page, 'Links').click();
  const link = panel(page).getByRole('link', { name: 'Status page' });
  await expect(link).toHaveAttribute('href', 'https://status.example.com');
  const popup = page.waitForEvent('popup');
  await link.click();
  await expect((await popup).locator('body')).toHaveText('All fine');
  await expect(panel(page)).toBeVisible();
});

test('contact: an email, or an event that the site listens for', async ({ page }) => {
  await open(page);
  await help(page).click();
  await tab(page, 'Still need help?').click();
  await expect(panel(page)).toContainText('We answer within a day.');
  await expect(panel(page).getByRole('link', { name: 'Write to us' })).toHaveAttribute('href', 'mailto:support@example.com');
  await page.unrouteAll();

  await page.evaluate(() => localStorage.clear());
  await open(page, { content: { sections: [contactBy({ type: 'event', name: 'open-chat' })] } });
  await page.evaluate(() => addEventListener('open-chat', () => (document.title = 'Chat is open')));
  await help(page).click();
  await panel(page).getByRole('button', { name: 'Chat with us' }).click();
  await expect(page).toHaveTitle('Chat is open');
  await expect(panel(page)).toHaveCount(0);
});

test('works with the keyboard alone', async ({ page }) => {
  await open(page);
  await help(page).focus();
  await page.keyboard.press('Enter');
  await expect(panel(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel(page).getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(input(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(tab(page, 'Guides')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tab(page, 'Still need help?')).toBeFocused();
  await expect(panel(page).getByRole('link', { name: 'Write to us' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(tab(page, 'First tasks')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Tab');
  await expect(panel(page).getByRole('button', { name: /Get started/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(help(page)).toBeFocused();
});

test('stays open on its tab while a single-page app changes its page', async ({ page }) => {
  await open(page);
  await help(page).click();
  await tab(page, 'Links').click();
  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Calendar');
  await page.waitForTimeout(400);
  await expect(tab(page, 'Links')).toHaveAttribute('aria-selected', 'true');
  await expect(help(page)).toHaveCount(1);
});

test('Fnara.start opens the panel, also when its button is there already', async ({ page }) => {
  await open(page);
  await expect(help(page)).toBeVisible();
  await start(page, center.id);
  await expect(panel(page)).toBeFocused();
  await expect(help(page)).toHaveCount(1);
});

test('counts as seen when it is opened, and tells what was clicked', async ({ page, request, baseURL }) => {
  const sent = async () => {
    const all = (await (await request.get(`${baseURL!.replace('localhost', '127.0.0.1')}/received`)).json()) as { path: string; body: { person: { id: string }; events?: { type: string; flowId?: string; sectionId?: string; itemId?: string }[] } }[];
    return all.filter(({ body }) => body.person.id === me).flatMap(({ body }) => body.events ?? []).filter(({ flowId }) => flowId === center.id).map(({ type, sectionId, itemId }) => [type, sectionId, itemId]);
  };
  const me = `reader-${Math.random()}`;
  await open(page, { path: '/home' });
  await page.evaluate((id) => (window as unknown as { Fnara: { identify(id: string): void } }).Fnara.identify(id), me);
  await expect(help(page)).toBeVisible();
  await help(page).click();
  await panel(page).getByRole('button', { name: 'Take the tour' }).click();
  await overlay(page).getByRole('dialog', { name: 'Welcome to User Guider' }).getByRole('button', { name: 'Close' }).click();
  await help(page).click();
  await tab(page, 'First tasks').click();
  await panel(page).getByRole('button', { name: /Get started/ }).click();
  await page.goto('about:blank');
  await expect.poll(sent).toEqual([
    ['guide_shown', undefined, undefined],
    ['resource_clicked', 'guides', 'tour'],
    ['guide_shown', undefined, undefined],
    ['resource_clicked', 'tasks', undefined],
  ]);
});

test('the close button covers no text, also when a title runs the other way', async ({ page }) => {
  for (const path of ['/projects', '/ar']) {
    await open(page, { path });
    await help(page).click();
    const [title, close] = await Promise.all([
      panel(page).getByRole('heading', { name: 'Help center' }).boundingBox(),
      panel(page).getByRole('button').first().boundingBox(),
    ]);
    expect(title!.x + title!.width <= close!.x || close!.x + close!.width <= title!.x).toBe(true);
    await page.unrouteAll();
  }
});

test('an article opens in the panel, and Back goes to where the person was', async ({ page }) => {
  await open(page);
  await help(page).click();
  await tab(page, 'Articles').click();
  await expect(panel(page).locator('summary')).toHaveText(['Basics', 'Projects']);
  await panel(page).getByRole('button', { name: 'Create your first project' }).click();
  await expect(heading(page, 'Create your first project')).toBeFocused();
  await expect(heading(page, 'Before you start')).toBeVisible();
  await expect(panel(page).getByRole('note')).toHaveText('Short names are easier to find & to read.');
  await expect(panel(page).getByRole('link', { name: /our website/ })).toHaveAttribute('target', '_blank');
  await expect(panel(page).getByRole('tab')).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Back' }).click();
  await expect(panel(page).getByRole('button', { name: 'Create your first project' })).toBeFocused();
  await panel(page).getByRole('button', { name: 'Create your first project' }).click();
  await panel(page).getByRole('button', { name: 'Take the tour' }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(overlay(page).getByRole('dialog', { name: 'Welcome to User Guider' })).toBeVisible();
});

test('opening an article asks the API nothing, and counts as one view', async ({ page, baseURL }) => {
  await open(page);
  const me = `reader-${Math.random()}`;
  await page.evaluate((id) => (window as unknown as { Fnara: { identify(id: string): void } }).Fnara.identify(id), me);
  await help(page).click();
  await tab(page, 'Articles').click();
  const files: string[] = [];
  page.on('request', (request) => /article/.test(request.url()) && files.push(new URL(request.url()).pathname));
  await panel(page).getByRole('button', { name: 'Invite people' }).click();
  await expect(panel(page)).toContainText('They get an email with a link.');
  expect(files).toEqual(['/articles/invite-people.en.12.json']);
  // The panel is made again for the new address. That is not one more view.
  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await page.waitForTimeout(400);
  await expect(panel(page)).toContainText('They get an email with a link.');
  // The view goes with the other events of the page.
  await page.goto('about:blank');
  const mine = async () => (await received(page, baseURL!, '/sdk/events')).filter(({ body }) => body.person.id === me).flatMap(({ body }) => body.events!.map(({ type, articleId }) => articleId ?? type));
  await expect.poll(mine).toEqual(['guide_shown', 'invite-people']);
});

test('keeps the article, how far it was read, and the search while a single-page app changes its page', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 460 });
  await open(page);
  await help(page).click();
  await input(page).fill('project');
  await panel(page).getByRole('button', { name: 'Create your first project' }).click();
  await expect(heading(page, 'Before you start')).toBeVisible();
  const body = panel(page).locator('.detail:not([hidden]) .body');
  await body.evaluate((element) => (element.scrollTop = 60));
  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Calendar');
  await page.waitForTimeout(400);
  await expect(heading(page, 'Before you start')).toBeAttached();
  expect(await body.evaluate((element) => element.scrollTop)).toBe(60);
  await panel(page).getByRole('button', { name: 'Back' }).click();
  await expect(input(page)).toHaveValue('project');
  await expect(panel(page).getByRole('button', { name: 'Create your first project' })).toBeVisible();
});

test('an article that does not load can be tried again', async ({ page }) => {
  await open(page);
  await page.route('**/articles/first-project*', (route) => route.abort(), { times: 1 });
  await help(page).click();
  await tab(page, 'Articles').click();
  await panel(page).getByRole('button', { name: 'Create your first project' }).click();
  await expect(panel(page)).toContainText('That did not work.');
  await panel(page).getByRole('button', { name: 'Try again' }).click();
  await expect(heading(page, 'Before you start')).toBeVisible();
});

test('tells whether an article helped, and says so when that did not arrive', async ({ page, baseURL }) => {
  await open(page);
  const me = `reader-${Math.random()}`;
  await page.evaluate((id) => (window as unknown as { Fnara: { identify(id: string): void } }).Fnara.identify(id), me);
  await help(page).click();
  await tab(page, 'Articles').click();
  await panel(page).getByRole('button', { name: 'Invite people' }).click();
  const answer = (name: string) => panel(page).getByRole('group', { name: 'Was this helpful?' }).getByRole('button', { name });
  await answer('Yes').click();
  await expect(answer('Yes')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel(page)).toContainText('Thank you for telling us.');
  const sent = async () => (await received(page, baseURL!, '/sdk/article-feedback')).filter(({ body }) => body.person.id === me).map(({ body }) => [body['articleId'], body['helpful']]);
  await expect.poll(sent).toEqual([['invite-people', true]]);
  await page.route('**/sdk/article-feedback', (route) => route.abort());
  await answer('No').click();
  await expect(panel(page)).toContainText('That did not work. Try again.');
  await expect(answer('Yes')).toHaveAttribute('aria-pressed', 'true');
  await expect(answer('No')).toHaveAttribute('aria-pressed', 'false');
});

test('searches articles and guides, also with a typing mistake, and loads the words only then', async ({ page }) => {
  await open(page);
  const files: string[] = [];
  page.on('request', (request) => /articles/.test(request.url()) && files.push(new URL(request.url()).pathname));
  await help(page).click();
  await expect(input(page)).toBeVisible();
  expect(files).toEqual([]);
  const lines = panel(page).getByRole('listitem');
  // Only in the text of the article.
  await input(page).fill('teamate');
  await expect(lines).toHaveText(['Invite people']);
  expect(files).toEqual(['/articles/search.en.12.json']);
  await expect(panel(page).getByRole('status')).toHaveText('Results: 1');
  await expect(panel(page).getByRole('tab')).toHaveCount(0);
  await input(page).fill('take tour');
  await expect(lines).toHaveText([/^Take the tour/, 'Create your first project']);
  // The first Escape is for the search, the second for the panel.
  await page.keyboard.press('Escape');
  await expect(input(page)).toHaveValue('');
  await expect(tab(page, 'Guides')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
});

test('a search that finds nothing says what to do next', async ({ page }) => {
  await open(page);
  await help(page).click();
  await input(page).fill('zebra $&');
  await expect(panel(page).getByText('Nothing found for “zebra $&”.').last()).toBeVisible();
  await expect(panel(page)).toContainText('Check the spelling');
  await expect(panel(page).getByRole('link', { name: 'Write to us' })).toBeVisible();
  await panel(page).getByRole('button', { name: 'Show everything' }).click();
  await expect(input(page)).toBeFocused();
  await expect(tab(page, 'Guides')).toBeVisible();
});

test('without the search file it still finds titles', async ({ page }) => {
  await open(page);
  await page.route('**/articles/search*', (route) => route.abort());
  await help(page).click();
  await input(page).fill('invite');
  await expect(panel(page).getByRole('listitem')).toHaveText(['Invite people']);
});

test('reads a translated article in its language, and another one in the main language', async ({ page }) => {
  await open(page, { path: '/ar' });
  await help(page).click();
  await tab(page, 'Articles').click();
  await panel(page).getByRole('button', { name: 'أنشئ أول مشروع لك' }).click();
  await expect(heading(page, 'قبل أن تبدأ')).toHaveCSS('direction', 'rtl');
  await panel(page).getByRole('button', { name: 'رجوع' }).click();
  await panel(page).getByRole('button', { name: 'Invite people' }).click();
  await expect(panel(page).getByText('They get an email')).toHaveCSS('direction', 'ltr');
});

test('the site hears nothing of what is typed', async ({ page }) => {
  await open(page);
  await page.evaluate(() => addEventListener('keydown', (event) => (document.title = `Heard ${event.key}`)));
  await help(page).click();
  await input(page).pressSequentially('abc');
  await expect(input(page)).toHaveValue('abc');
  await expect(page).not.toHaveTitle(/Heard/);
});

test("the button counts the updates that are new, until the person sees the list", async ({ page }) => {
  await open(page, { updates: [update('old', 40), update('a', 3), update('b', 1), update('later', -2)] });
  const launcher = overlay(page).getByRole('button', { name: /^Help/ });
  await expect(launcher).toHaveAccessibleName('Help 2 new');
  await launcher.click();
  // On another tab nobody saw them yet.
  await expect(launcher).toHaveAccessibleName('Help 2 new');
  await tab(page, "What's new").click();
  await expect(launcher).toHaveAccessibleName('Help');
  // Newest first, and nothing from the future.
  const lines = panel(page).getByRole('listitem');
  await expect(lines).toHaveText([/^Not seen yet.*Update b/, /^Not seen yet.*Update a/, /^Update old/]);
  await launcher.click();
  await launcher.click();
  await expect(lines).toHaveText([/^Update b/, /^Update a/, /^Update old/]);
  await page.reload();
  await expect(launcher).toHaveAccessibleName('Help');
  // Somebody else did not see them.
  await page.evaluate(() => (window as unknown as { Fnara: { identify(id: string): void } }).Fnara.identify('first'));
  await page.evaluate(() => (window as unknown as { Fnara: { identify(id: string): void } }).Fnara.identify('second'));
  await expect(launcher).toHaveAccessibleName('Help 2 new');
});

test('without tabs, opening the panel is enough to have seen them', async ({ page }) => {
  await open(page, { content: { tabs: false }, updates: [update('a', 1)] });
  const launcher = overlay(page).getByRole('button', { name: /^Help/ });
  await expect(launcher).toHaveAccessibleName('Help 1 new');
  await launcher.click();
  await expect(launcher).toHaveAccessibleName('Help');
});

test('an update opens in the panel, takes a reaction, and takes it back', async ({ page, baseURL }) => {
  await open(page, { path: '/home', updates: [update('a', 1, { title: 'Dark mode is here' })] });
  const me = `reader-${Math.random()}`;
  await page.evaluate((id) => (window as unknown as { Fnara: { identify(id: string): void } }).Fnara.identify(id), me);
  await overlay(page).getByRole('button', { name: /^Help/ }).click();
  await tab(page, "What's new").click();
  await panel(page).getByRole('button', { name: /Dark mode is here/ }).click();
  await expect(heading(page, 'Dark mode is here')).toBeFocused();
  await expect(panel(page)).toContainText('Open your settings and pick Dark.');
  await expect(panel(page).getByRole('img', { name: 'The dashboard in dark colors' })).toBeAttached();
  const face = (name: string) => panel(page).getByRole('group', { name: 'What do you think?' }).getByRole('button', { name });
  const sent = async () => (await received(page, baseURL!, '/sdk/update-reaction')).filter(({ body }) => body.person.id === me).map(({ body }) => [body['updateId'], body['reaction']]);
  await face('Love it').click();
  await expect(face('Love it')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(sent).toEqual([['a', 'love']]);
  await face('Love it').click();
  await expect(face('Love it')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(sent).toEqual([['a', 'love'], ['a', null]]);
  await face('It is okay').click();
  await expect.poll(sent).toHaveLength(3);
  // One that does not arrive goes back to the last one that did.
  await page.route('**/sdk/update-reaction', (route) => route.abort());
  await face('Not for me').click();
  await expect(panel(page)).toContainText('That did not work. Try again.');
  await expect(face('It is okay')).toHaveAttribute('aria-pressed', 'true');
  // Also after the address changed.
  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await page.waitForTimeout(400);
  await expect(heading(page, 'Dark mode is here')).toBeVisible();
  await expect(face('It is okay')).toHaveAttribute('aria-pressed', 'true');
  await panel(page).getByRole('button', { name: 'Back' }).click();
  await expect(tab(page, "What's new")).toHaveAttribute('aria-selected', 'true');
  await page.goto('about:blank');
  const mine = async () => (await received(page, baseURL!, '/sdk/events')).filter(({ body }) => body.person.id === me).flatMap(({ body }) => body.events as unknown as { type: string; itemId?: string }[]).filter(({ type }) => type === 'resource_clicked').map(({ itemId }) => itemId);
  await expect.poll(mine).toEqual(['a']);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test('it is the whole screen, keeps the focus, and gives it back', async ({ page }) => {
    await open(page);
    await help(page).click();
    expect(await panel(page).boundingBox()).toEqual({ x: 0, y: 0, width: 320, height: 568 });
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement?.id === 'fnara-overlay-root')).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(help(page)).toBeFocused();
    // What the back button of a phone does: the browser closes the dialog by itself.
    await help(page).click();
    await panel(page).evaluate((dialog: HTMLDialogElement) => dialog.close());
    await expect(help(page)).toBeFocused();
    await expect(help(page)).toHaveAttribute('aria-expanded', 'false');
    await help(page).click();
    await expect(panel(page)).toBeVisible();
    // In an article, Back goes to the list first. The browser asks with `cancel`.
    await tab(page, 'Articles').click();
    await panel(page).getByRole('button', { name: 'Invite people' }).click();
    const goesOn = await panel(page).evaluate((dialog) => dialog.dispatchEvent(new Event('cancel', { cancelable: true })));
    expect(goesOn).toBe(false);
    await expect(panel(page).getByRole('button', { name: 'Invite people' })).toBeFocused();
  });
});

for (const path of ['/projects', '/ar', '/strict']) {
  for (const tabs of [true, false]) {
    test(`axe finds nothing and no policy breaks on ${path} ${tabs ? 'with' : 'without'} tabs`, async ({ page }) => {
      const problems: string[] = [];
      page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
      page.on('pageerror', (error) => problems.push(error.message));
      await open(page, { path, content: { tabs }, updates: [update('a', 1, { labels: [{ id: 'new', text: 'Fresh', color: '#16a34a' }, { id: 'pale', text: 'Pale', color: '#fef08a' }] }), update('dark-mode', 50)] });
      const axe = async () =>
        (await new AxeBuilder({ page }).include('#fnara-overlay-root').analyze()).violations.map((found) => [found.id, ...found.nodes.map((node) => node.html)]);
      await overlay(page).getByRole('button', { name: /^Help/ }).click();
      await expect(panel(page)).toHaveCSS('opacity', '1');
      expect(await axe()).toEqual([]);
      if (tabs) {
        for (const each of await panel(page).getByRole('tab').all()) {
          await each.click();
          await expect(each).toHaveAttribute('aria-selected', 'true');
          expect(await axe()).toEqual([]);
        }
        await tab(page, "What's new").click();
        await panel(page).getByRole('listitem').getByRole('button').first().click();
        await expect(panel(page).getByRole('group').last()).toBeVisible();
        expect(await axe()).toEqual([]);
        await panel(page).locator('.detail:not([hidden]) .back').click();
        await tab(page, 'Articles').click();
        await panel(page).locator('.everything').getByRole('listitem').getByRole('button').last().click();
        await expect(panel(page).getByRole('group').last()).toBeVisible();
        expect(await axe()).toEqual([]);
        await panel(page).locator('.detail:not([hidden]) .back').click();
        for (const text of ['project', 'zebra']) {
          await panel(page).getByRole('searchbox').fill(text);
          await expect(panel(page).locator('.everything:not([hidden])').getByText(text === 'zebra' ? /zebra/ : /.*/).first()).toBeVisible();
          await page.waitForTimeout(300);
          expect(await axe()).toEqual([]);
        }
      }
      expect(problems).toEqual([]);
    });
  }
}
