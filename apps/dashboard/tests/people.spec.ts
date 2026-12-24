import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { Backend, at, tidemark } from './backend';

const ago = (days: number) => new Date(Date.now() - days * 86_400_000 - 60_000).toISOString();
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const omar = { id: id(1), type: 'known', externalId: 'u-omar', traits: { name: 'Omar Saleh', email: 'omar@example.com', plan: 'free', seats: 3 }, firstSeenAt: ago(40), lastSeenAt: ago(1), guidesCompleted: 2 };
const visitor = { id: id(2), type: 'anonymous', externalId: '1a2b3c4d-9999', traits: {}, firstSeenAt: ago(2), lastSeenAt: ago(2), guidesCompleted: 0 };
const welcome = { id: id(11), name: 'Welcome tour', type: 'tour', stage: 'published' };
const progress = { state: 'completed', stepId: null, completedItems: [], timesShown: 2, firstShownAt: ago(9), lastShownAt: ago(3), completedAt: ago(3) };
const profile = {
  ...omar,
  guides: [{ ...welcome, progress }, { id: id(12), name: 'News', type: 'announcement', stage: 'paused', progress: null }],
  surveys: [
    { id: 's', guideId: id(13), guideName: 'How is it going?', startedAt: ago(5), completedAt: null, answers: [{ questionId: 'q', question: { id: 'q', type: 'nps', title: 'Would you recommend us?', required: true }, answer: 9 }] },
  ],
  activity: [
    { id: 'a1', type: 'guide_completed', at: ago(3), item: { id: welcome.id, name: welcome.name }, partId: null, name: null },
    { id: 'a2', type: 'custom', at: ago(4), item: null, partId: null, name: 'invoice_sent' },
  ],
};
const attributes = [{ name: 'beta', type: 'boolean' }, { name: 'plan', type: 'text' }, { name: 'seats', type: 'number' }, { name: 'signedUp', type: 'date' }];

interface Asked {
  search: string;
  tab: string;
  page?: number;
  rules: { match: string; rules: unknown[] };
}

/** The part of the API behind the users. `asked` has every body and change. */
class PeopleBackend extends Backend {
  people = [omar, visitor] as (typeof omar | typeof visitor)[];
  counts = { all: 120, new: 1, active: 2, inactive: 0 };
  profile: typeof profile | null = profile;
  visitorGuides: typeof profile.guides = [];
  readonly asked: { rest: string; body?: Asked }[] = [];
  readonly checked: (string | null)[] = [];

  override async signIn(page: Page): Promise<this> {
    await super.signIn(page);
    await page.route('http://localhost:3000/v1/projects/*/{people,guides}{,/**}', async (route) => {
      const request = route.request();
      const { pathname, searchParams } = new URL(request.url());
      const rest = pathname.split('/').slice(4).join('/');
      if (this.down) return route.abort();
      if (request.method() !== 'GET') this.asked.push({ rest: `${request.method()} ${rest}`, body: request.postDataJSON() ?? undefined });
      if (rest === 'people/search') return route.fulfill({ json: { people: request.postDataJSON().tab === 'inactive' ? [] : this.people, pageSize: 50, counts: this.counts } });
      if (rest === 'people/export') return route.fulfill({ body: '\uFEFFUser id\r\nu-omar\r\n', contentType: 'text/csv; charset=utf-8' });
      if (rest === 'people/attributes') return route.fulfill({ json: attributes });
      if (rest === 'guides') return route.fulfill({ json: [welcome, { ...welcome, id: id(14), name: 'Forgotten', stage: 'draft' }] });
      if (rest.endsWith('/check')) {
        const url = searchParams.get('url');
        this.checked.push(url);
        const draft = rest.includes(id(14));
        return route.fulfill({
          json: {
            guide: draft ? { ...welcome, name: 'Forgotten', stage: 'draft' } : welcome,
            result: draft || !url ? (draft ? 'failed' : 'waiting') : 'failed',
            checks: [
              { type: 'live', result: draft ? 'failed' : 'passed', stage: draft ? 'draft' : 'published' },
              { type: 'person', result: url ? 'failed' : 'passed', rules: [{ rule: { trait: 'plan', op: 'is', value: 'pro' }, passed: false, value: 'free' }] },
              { type: 'page', result: url ? 'passed' : 'waiting', rules: [{ rule: { op: 'path_is', value: '/billing', join: 'and' }, passed: !!url }] },
            ],
            first: [],
            lastEventAt: null,
          },
        });
      }
      if (request.method() === 'POST' && rest.endsWith('/reset')) {
        this.profile = { ...profile, guides: [{ ...profile.guides[0]!, progress: null as never }, profile.guides[1]!] };
        return route.fulfill({ status: 204 });
      }
      if (request.method() === 'DELETE') {
        this.people = this.people.filter((person) => !rest.endsWith(person.id));
        return route.fulfill({ status: 204 });
      }
      if (rest === `people/${omar.id}` && this.profile) return route.fulfill({ json: this.profile });
      if (rest === `people/${visitor.id}`) return route.fulfill({ json: { ...visitor, guides: this.visitorGuides, surveys: [], activity: [] } });
      return route.fulfill({ status: 404, json: { code: 'not_found', message: 'This person does not exist.', fields: [], requestId: 'r' } });
    });
    return this;
  }
  get last() {
    return this.asked.at(-1)?.body as Asked;
  }
}

const open = async (page: Page, path = 'users') => {
  const backend = await new PeopleBackend().signIn(page);
  await page.goto(at(tidemark, path));
  return backend;
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const dialog = (page: Page) => page.locator('dialog[open]');
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });

test('the list is searched and paged, and the way back from a person leads to the same list', async ({ page }) => {
  const backend = await open(page);
  await expect(link(page, 'Omar Saleh')).toBeVisible();
  await expect(link(page, 'Visitor 1a2b3c4d')).toBeVisible();
  await expect(page.getByText('Page 1 of 3')).toBeVisible();
  await button(page, 'Next').click();
  await expect.poll(() => backend.last.page).toBe(2);
  await page.getByLabel('Search users').fill('omar@example.com');
  await expect.poll(() => backend.last).toMatchObject({ search: 'omar@example.com', page: 1 });
  await button(page, 'Active 2').click();
  await expect.poll(() => backend.last.tab).toBe('active');
  // A name or an email has no place in an address.
  await expect(page).toHaveURL(at(tidemark, 'users'));

  await link(page, 'Omar Saleh').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Omar Saleh' })).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Search users')).toHaveValue('omar@example.com');
  await expect(button(page, 'Active 2')).toHaveAttribute('aria-pressed', 'true');
  expect(backend.last).toMatchObject({ search: 'omar@example.com', tab: 'active', page: 1 });
});

test('people are filtered by attribute', async ({ page }) => {
  const backend = await open(page);
  await button(page, 'Filter by attribute').click();
  const rule = (n: number) => dialog(page).getByRole('group', { name: `Rule ${n}` });
  await rule(1).getByLabel('Attribute').selectOption('seats');
  await rule(1).getByLabel('Comparison').selectOption({ label: 'is more than' });
  await button(page, 'Show users').click();
  await expect(page.getByText('Write a number.')).toBeVisible();
  await expect(rule(1).getByLabel('Value')).toBeFocused();
  await rule(1).getByLabel('Value').fill('2');
  await button(page, 'Add rule').click();
  await dialog(page).getByLabel('Show users who match').selectOption('any');
  await button(page, 'Show users').click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => backend.last.rules).toEqual({ match: 'any', rules: [{ trait: 'seats', op: 'greater_than', value: 2 }, { trait: 'beta', op: 'is', value: true }] });

  await button(page, 'Remove filter: beta is yes').click();
  await expect.poll(() => backend.last.rules.rules).toHaveLength(1);
  // What is there already can be changed.
  await button(page, 'Filter by attribute').click();
  await expect(rule(1).getByLabel('Value')).toHaveValue('2');
  await page.keyboard.press('Escape');

  await button(page, 'Inactive 0').click();
  await button(page, 'Clear filters').click();
  await expect.poll(() => backend.last.rules.rules).toEqual([]);
  await expect(page.getByText('Nobody inactive')).toBeVisible();

  // Not even for a moment, while the next answer is on its way.
  let answer = () => {};
  const waiting = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/people/search', async (route) => {
    await waiting;
    return route.fallback();
  });
  await button(page, 'All 120').click();
  await expect(page.getByText('Loading…')).toBeVisible();
  await expect(page.getByText('No users yet')).toHaveCount(0);
  answer();
  await expect(link(page, 'Omar Saleh')).toBeVisible();
});

test('the export has the same filters, with what was typed a moment ago, and keeps its first character', async ({ page }) => {
  const backend = await open(page);
  await expect(link(page, 'Omar Saleh')).toBeVisible();
  await page.getByLabel('Search users').fill('omar');
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Export CSV').click()]);
  expect(download.suggestedFilename()).toBe('users.csv');
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  expect(Buffer.concat(chunks).toString()).toBe('\uFEFFUser id\r\nu-omar\r\n');
  expect(backend.asked.find(({ rest }) => rest === 'POST people/export')?.body).toMatchObject({ search: 'omar', tab: 'all' });
});

test('the list says when it cannot load, and tries again', async ({ page }) => {
  const backend = await new PeopleBackend().signIn(page);
  await page.route('**/people/search', (route) => (backend.asked.length ? route.fallback() : route.abort()));
  await page.goto(at(tidemark, 'users'));
  await expect(page.getByRole('alert')).toContainText('We could not reach the server.');
  backend.asked.push({ rest: 'now it works' });
  await button(page, 'Try again').click();
  await expect(link(page, 'Omar Saleh')).toBeVisible();
});

test('a person has details, guides, answers and activity, and a guide is reset', async ({ page }) => {
  const backend = await open(page, `users/${omar.id}`);
  await expect(page.getByText('u-omar')).toBeVisible();
  await expect(page.getByText('“free”')).toBeVisible();
  await expect(page.getByText('Completed 3 days ago, seen 2 times')).toBeVisible();
  await expect(page.getByText('9 of 10')).toBeVisible();
  await expect(page.getByText('Completed Welcome tour')).toBeVisible();
  await expect(page.getByText('Your site sent “invoice_sent”')).toBeVisible();
  // Never seen, so there is nothing to reset.
  await expect(button(page, 'Reset News')).toHaveCount(0);
  await button(page, 'Reset Welcome tour').click();
  await expect(dialog(page)).toContainText(
    'We forget how far they got. They stay counted in the guides list and the results, and their events and answers are kept. ' +
      'On your site, the reset takes effect from their next visit, after 30 minutes without activity.',
  );
  await dialog(page).getByRole('button', { name: 'Reset guide' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Guide reset' })).toBeVisible();
  await expect(button(page, 'Reset Welcome tour')).toHaveCount(0);
  expect(backend.asked.map(({ rest }) => rest)).toEqual([`POST people/${omar.id}/guides/${welcome.id}/reset`]);
});

test('a reset for a user who is not signed in says that their browser still remembers', async ({ page }) => {
  const backend = await new PeopleBackend().signIn(page);
  backend.visitorGuides = [profile.guides[0]!];
  await page.goto(at(tidemark, `users/${visitor.id}`));
  await button(page, 'Reset Welcome tour').click();
  await expect(dialog(page)).toContainText(
    'We forget how far they got. They stay counted in the guides list and the results, and their events and answers are kept. ' +
      'They are not signed in, so their browser still remembers it and the reset changes nothing there.',
  );
});

test('a person is deleted after typing it, and is gone from the list', async ({ page }) => {
  await open(page, `users/${omar.id}`);
  await button(page, 'Delete user').click();
  const agree = dialog(page).getByRole('button', { name: 'Delete user' });
  await expect(agree).toBeDisabled();
  await dialog(page).getByRole('textbox').fill('delete');
  await agree.click();
  await expect(page).toHaveURL(at(tidemark, 'users'));
  await expect(link(page, 'Visitor 1a2b3c4d')).toBeVisible();
  await expect(link(page, 'Omar Saleh')).toHaveCount(0);
});

test('the check says for each rule what decided it, also for a guide that nobody published', async ({ page }) => {
  const backend = await open(page, `users/${omar.id}`);
  await button(page, 'Check Welcome tour').click();
  await expect(dialog(page)).toContainText('Omar Saleh may still see “Welcome tour”.');
  await expect(dialog(page)).toContainText('Write the address of a page above to check it.');
  const field = dialog(page).getByLabel('Page (optional)');
  await field.fill('http://');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toContainText('Write the full address');
  await field.fill('app.tidemark.example/billing?a=1&b=2');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toContainText('Omar Saleh does not see “Welcome tour”.');
  await expect(dialog(page)).toContainText('plan is “pro”');
  await expect(dialog(page)).toContainText('Theirs: “free”');
  expect(backend.checked).toEqual([null, 'https://app.tidemark.example/billing?a=1&b=2']);
  // Again, because something can have changed.
  await dialog(page).getByRole('button', { name: 'Check', exact: true }).click();
  await expect.poll(() => backend.checked).toHaveLength(3);
  await dialog(page).getByLabel('Guide').selectOption({ label: 'Forgotten (draft)' });
  await expect(dialog(page)).toContainText('It is a draft. Publish it first.');
});

test('a page can be checked while the first answer is still on its way', async ({ page }) => {
  await open(page, `users/${omar.id}`);
  let answer = () => {};
  const waiting = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/check', async (route) => {
    await waiting;
    return route.fallback();
  });
  await button(page, 'Check Welcome tour').click();
  await dialog(page).getByLabel('Page (optional)').fill('app.tidemark.example/billing');
  await page.keyboard.press('Enter');
  answer();
  await expect(dialog(page)).toContainText('This page fits.');
});

test('going to another person from the search box shows only that person', async ({ page }) => {
  const backend = await open(page, `users/${omar.id}`);
  backend.found = { people: [{ id: visitor.id, name: 'Visitor', email: null }] };
  await expect(page.getByRole('heading', { level: 1, name: 'Omar Saleh' })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('visitor');
  await page.getByRole('option', { name: 'Visitor' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Visitor 1a2b3c4d' })).toBeVisible();
  await expect(page.getByText('u-omar')).toHaveCount(0);
});

/** From one person to another with the search box. The page is the same one, so Back keeps it too. */
const jumpTo = async (page: Page, backend: PeopleBackend, person: { id: string }, name: string) => {
  backend.found = { people: [{ id: person.id, name, email: null }] };
  await page.keyboard.press('Control+k');
  await page.keyboard.type(name);
  await page.getByRole('option', { name }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
};

test('Back answers an open delete question with no', async ({ page }) => {
  const backend = await open(page, `users/${omar.id}`);
  await expect(page.getByText('u-omar')).toBeVisible();
  await jumpTo(page, backend, visitor, 'Visitor 1a2b3c4d');
  await button(page, 'Delete user').click();
  await expect(dialog(page)).toContainText('Delete Visitor 1a2b3c4d?');
  await dialog(page).getByRole('textbox').fill('delete');
  await page.goBack();
  await expect(page.getByText('u-omar')).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  expect(backend.asked).toEqual([]);
  // The next question starts empty, has the focus, and gives it back.
  await button(page, 'Delete user').click();
  await expect(dialog(page)).toContainText('Delete Omar Saleh?');
  await expect(dialog(page).getByRole('textbox')).toBeFocused();
  await expect(dialog(page).getByRole('textbox')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page, 'Delete user')).toBeFocused();
  expect(backend.asked).toEqual([]);
});

test('Back answers an open reset question with no', async ({ page }) => {
  const backend = await open(page, `users/${visitor.id}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Visitor 1a2b3c4d' })).toBeVisible();
  await jumpTo(page, backend, omar, 'Omar Saleh');
  await button(page, 'Reset Welcome tour').click();
  await expect(dialog(page)).toContainText('for Omar Saleh?');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Visitor 1a2b3c4d' })).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  expect(backend.asked).toEqual([]);
});

test('Back to the list answers an open question with no', async ({ page }) => {
  const backend = await open(page);
  await link(page, 'Omar Saleh').click();
  await button(page, 'Delete user').click();
  await dialog(page).getByRole('textbox').fill('delete');
  await page.goBack();
  await expect(link(page, 'Visitor 1a2b3c4d')).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  // Only the list was asked for.
  expect(backend.asked.filter(({ rest }) => rest !== 'POST people/search')).toEqual([]);
});

test('a person who is gone is said to be gone', async ({ page }) => {
  await open(page, `users/${id(99)}`);
  await expect(page.getByRole('heading', { name: 'This user does not exist' })).toBeVisible();
  await link(page, 'See all users').click();
  await expect(page).toHaveURL(at(tidemark, 'users'));
});

for (const width of [390, 1280]) {
  for (const place of ['list', 'filter', 'person', 'check']) {
    test(`the ${place} fits and has no accessibility problems at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const long = 'x'.repeat(180);
      const backend = await new PeopleBackend().signIn(page);
      backend.people = [omar, { ...omar, id: id(3), externalId: long, traits: { name: long, email: `${long}@example.com` } as never }];
      backend.profile = { ...profile, externalId: long, traits: { ...omar.traits, name: long, [long.slice(0, 100)]: long } as never };
      await page.goto(at(tidemark, place === 'person' || place === 'check' ? `users/${omar.id}` : 'users'));
      if (place === 'filter') {
        await button(page, 'Filter by attribute').click();
        await expect(dialog(page).getByLabel('Attribute')).toBeVisible();
      }
      if (place === 'check') {
        await button(page, 'Check Welcome tour').click();
        await expect(dialog(page).getByRole('list', { name: 'Rules' })).toBeVisible();
      }
      await expect(page.getByText('Loading…')).toHaveCount(0);
      await expect(page.getByRole('main').getByText(long).first()).toBeAttached();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => [id, ...nodes.map((node) => node.html.slice(0, 300))])).toEqual([]);
      await page.screenshot({ path: `${process.env['SHOTS'] ?? test.info().outputDir}/${place}-${width}.png` });
    });
  }
}
