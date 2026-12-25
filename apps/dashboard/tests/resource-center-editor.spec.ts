import AxeBuilder from '@axe-core/playwright';
import type { ResourceCenterContent } from '@fnara/contracts';
import { checkGuideDraft, finishedGuideSchemas } from '@fnara/contracts/schemas';
import { expect, test, type Page } from '@playwright/test';
import { Backend, at, guides, tidemark } from './backend';

const targeting = { pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'always', delaySeconds: 0, priority: 50 };
const center = (): ResourceCenterContent => ({
  title: 'Help center',
  search: true,
  tabs: false,
  button: { label: 'Help', corner: 'bottom-right' },
  sections: [
    { type: 'articles', id: 'articles', title: 'Articles' },
    { type: 'updates', id: 'updates', title: "What's new" },
  ],
});

const open = async (page: Page, content = center(), before: (backend: Backend) => void = () => {}) => {
  const backend = await new Backend().signIn(page);
  backend.guides = guides();
  const guide = backend.guides.find(({ type }) => type === 'resource_center')!;
  guide.draft = { targeting, content } as unknown as Record<string, unknown>;
  before(backend);
  await page.goto(at(tidemark, `guides/${guide.id}`));
  await expect(page.getByRole('heading', { name: 'Sections', exact: true })).toBeVisible();
  const draft = () => backend.guides.find(({ id }) => id === guide.id)!.draft as unknown as { content: ResourceCenterContent };
  const idOf = (name: string) => backend.guides.find((one) => one.name === name)!.id;
  return { draft, content: () => draft().content, idOf };
};
const rows = (page: Page) => page.locator('app-part-list [data-part]');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const group = (page: Page, name: string) => page.getByRole('group', { name, exact: true });
/** Waits for the fields of the new section, which has this title. */
const add = async (page: Page, type: string, title: string) => {
  await button(page, 'Add section').click();
  await page.getByRole('menuitem', { name: type }).click();
  await expect(page.getByLabel('Title of the section')).toHaveValue(title);
};

test('sections of every type are written, and the draft can be published', async ({ page }) => {
  const { content, draft, idOf } = await open(page, { ...center(), sections: [] });
  await expect(page.getByText('Add at least one section.')).toBeVisible();

  await add(page, 'Guides', 'Guides');
  await expect(rows(page).nth(0)).toContainText('No guide chosen');
  const first = group(page, 'Guide 1');
  // The title follows until it is written by hand.
  await first.getByLabel('Guide to start').selectOption('Quarterly NPS');
  await expect(first.getByLabel('Title')).toHaveValue('Quarterly NPS');
  await first.getByLabel('Guide to start').selectOption('Welcome to Tidemark');
  // It has no title of its own yet.
  await expect(first.getByLabel('Title')).toHaveValue('Welcome to Tidemark');
  await button(page, 'Add guide').click();
  const second = group(page, 'Guide 2');
  await expect(second.getByLabel('Guide to start')).toBeFocused();
  await second.getByLabel('Title').fill('Take part');
  await second.getByLabel('Explanation').fill('One minute.');
  await second.getByLabel('Guide to start').selectOption('Get started');
  await expect(second.getByLabel('Title')).toHaveValue('Take part');
  await button(page, 'Move guide 2 up').click();
  await expect(group(page, 'Guide 1').getByLabel('Title')).toHaveValue('Take part');

  await add(page, 'Checklist', 'Get started');
  const checklist = page.getByLabel('Checklist', { exact: true });
  await expect(checklist.locator('option')).toHaveText(['Choose a guide', 'Get started']);
  await checklist.selectOption('Get started');

  await add(page, 'Links', 'Links');
  const link = group(page, 'Link 1');
  await link.getByLabel('Address').fill('tidemark');
  await expect(rows(page).nth(2)).toContainText('A link is not finished');
  await link.getByLabel('Address').fill('https://tidemark.example/status');
  await link.getByLabel('Title').fill('Status');
  await link.getByRole('checkbox', { name: 'Open in a new tab' }).uncheck();
  await expect(rows(page).nth(2)).not.toContainText('not finished');

  await add(page, 'Contact', 'Contact us');
  await expect(rows(page).nth(3)).toContainText('No way to reach you yet');
  await page.getByLabel('Email address').fill('help@');
  await expect(page.getByLabel('Email address')).toHaveAccessibleDescription('Use an address like help@example.com');
  await page.getByLabel('Email address').fill('help@tidemark.example');
  await page.getByLabel('Text (optional)').fill('We answer today.');

  const id = expect.any(String);
  await expect.poll(() => content().sections).toEqual([
    {
      id,
      type: 'flows',
      title: 'Guides',
      items: [
        { id, flowId: idOf('Get started'), title: 'Take part', text: 'One minute.' },
        { id, flowId: idOf('Welcome to Tidemark'), title: 'Welcome to Tidemark' },
      ],
    },
    { id, type: 'checklist', title: 'Get started', flowId: idOf('Get started') },
    { id, type: 'links', title: 'Links', items: [{ id, title: 'Status', url: 'https://tidemark.example/status', newTab: false }] },
    { id, type: 'contact', title: 'Contact us', text: 'We answer today.', buttonLabel: 'Write to us', action: { type: 'email', address: 'help@tidemark.example' } },
  ]);
  expect(finishedGuideSchemas.resource_center.safeParse(draft()).success).toBe(true);
  await expect(page.locator('app-part-list .field-error')).toHaveCount(0);
});

test('people can also be sent to a page or to a chat, and the last link can be removed', async ({ page }) => {
  const { content, draft } = await open(page);
  await add(page, 'Contact', 'Contact us');
  await page.getByLabel('The button', { exact: true }).selectOption('Opens a page');
  await page.getByLabel('Page', { exact: true }).fill('/contact');
  await expect.poll(() => content().sections[2]).toMatchObject({ action: { type: 'link', url: '/contact' } });
  await page.getByLabel('The button', { exact: true }).selectOption('Opens your own chat');
  await page.getByLabel('Name of the event').fill('open_chat');
  await expect(page.getByLabel('Name of the event')).toHaveAccessibleDescription(/^Your page gets this event/);
  await expect(page.getByText('has not sent this event')).toHaveCount(0);
  await expect.poll(() => content().sections[2]).toMatchObject({ action: { type: 'event', name: 'open_chat' } });
  expect(finishedGuideSchemas.resource_center.safeParse(draft()).success).toBe(true);

  await add(page, 'Links', 'Links');
  await button(page, 'Remove link 1').click();
  await expect(button(page, 'Add link')).toBeFocused();
  await expect(rows(page).nth(3)).toContainText('Needs a link');
  await expect.poll(() => content().sections[3]).toMatchObject({ items: [] });
  expect(checkGuideDraft('resource_center', draft())).toEqual([]);
});

test('a double click removes one link, not the next one too', async ({ page }) => {
  const links = ['A', 'B', 'C'].map((title) => ({ id: title, title, url: '/x', newTab: false }));
  const { content } = await open(page, { ...center(), sections: [{ type: 'links', id: 'links', title: 'Links', items: links }] });
  await button(page, 'Remove link 1').dblclick();
  await expect(group(page, 'Link 1').getByLabel('Title')).toHaveValue('B');
  await expect.poll(() => content().sections[0]).toMatchObject({ items: [{ id: 'B' }, { id: 'C' }] });
});

test('old drafts that lack a part open, and can be saved', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  const sections = ['flows', 'links', 'checklist', 'contact'].map((type) => ({ id: type, type }));
  await open(page, { sections } as unknown as ResourceCenterContent);
  await expect(rows(page)).toHaveCount(4);
  for (const row of await rows(page).all()) {
    await row.click();
    await expect(page.getByLabel('Title of the section')).toHaveValue('');
  }
  const { draft, content } = await open(page, undefined as unknown as ResourceCenterContent);
  await page.getByLabel('Text on the button').fill('Help');
  await expect.poll(() => content()?.button.label).toBe('Help');
  expect(checkGuideDraft('resource_center', draft())).toEqual([]);
  expect(errors).toEqual([]);
});

test('the whole resource center has a name, a button, search and tabs', async ({ page }) => {
  const { content } = await open(page);
  const search = page.getByRole('checkbox', { name: 'Search' });
  await expect(search).toHaveAccessibleDescription('Finds articles and guides.');
  await page.getByLabel('Name', { exact: true }).fill('Support');
  await page.getByLabel('Text under it').fill('How can we help?');
  await page.getByLabel('Text on the button').fill('');
  await expect(page.getByLabel('Text on the button')).toHaveAccessibleDescription('Write one. The guide cannot be published without it.');
  await page.getByLabel('Text on the button').fill('Support');
  await page.getByLabel('Corner of the window').selectOption('Bottom left');
  await page.getByRole('checkbox', { name: 'A tab for each section' }).check();
  await expect.poll(content).toEqual({ ...center(), title: 'Support', subtitle: 'How can we help?', tabs: true, button: { label: 'Support', corner: 'bottom-left' } });
  await page.getByLabel('Text under it').fill('');
  await expect.poll(() => 'subtitle' in content()).toBe(false);
  await button(page, 'Delete section').press('Enter');
  await expect(search).toHaveAccessibleDescription('Shows only with a section for articles or guides.');
  await search.uncheck();
  await expect.poll(() => content().search).toBe(false);
});

test('it says when another resource center is live, but not for a paused one', async ({ page }) => {
  const other = (stage: string) => (backend: Backend) => {
    const [first] = backend.guides;
    Object.assign(first!, { type: 'resource_center', name: 'Old help', stage });
    // This one is found by its type, and it comes later in the list.
    backend.guides.push(backend.guides.shift()!);
  };
  await open(page, center(), other('published'));
  await expect(page.getByText('“Old help” is live now. Pause that one before you publish this one.')).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await open(page, center(), other('paused'));
  await expect(page.getByLabel('Title of the section')).toBeVisible();
  await expect(page.getByText('is live now')).toHaveCount(0);
});

for (const width of [390, 1280]) {
  test(`fits and has no accessibility problems at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    const check = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    };
    await add(page, 'Guides', 'Guides');
    await check();
    await add(page, 'Links', 'Links');
    await check();
    await add(page, 'Contact', 'Contact us');
    await check();
  });
}
