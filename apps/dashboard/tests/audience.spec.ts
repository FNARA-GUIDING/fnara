import AxeBuilder from '@axe-core/playwright';
import { checkGuideDraft, targetingSchema } from '@fnara/contracts/schemas';
import type { PersonRules, Targeting } from '@fnara/contracts';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { Backend, at, guides, tidemark } from './backend';

test.use({ timezoneId: 'Africa/Tunis' });

const tour = '00000000-0000-0000-0000-0000000000a1';
const center = '00000000-0000-0000-0000-0000000000a4';
const everyone: Targeting = { pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'once', delaySeconds: 0, priority: 50 };
const attributes = [{ name: 'beta', type: 'boolean' }, { name: 'plan', type: 'text' }, { name: 'seats', type: 'number' }, { name: 'signedUp', type: 'date' }];

/** `matching` is how many of the 120 known people pass rules. */
class AudienceBackend extends Backend {
  matching = 7;
  known = 120;
  names = true;
  readonly counted: PersonRules[] = [];
  /** What the API would have refused to save. */
  readonly refused: unknown[] = [];

  override async signIn(page: Page): Promise<this> {
    await super.signIn(page);
    await page.route('http://localhost:3000/v1/projects/*/people/*', (route) => {
      const [, last] = /\/people\/(\w+)$/.exec(new URL(route.request().url()).pathname)!;
      if (last === 'search') {
        const { rules } = route.request().postDataJSON();
        if (rules) this.counted.push(rules);
        const all = rules?.rules.length ? this.matching : this.known;
        return route.fulfill({ json: { people: [], pageSize: 50, counts: { all, new: 0, active: 0, inactive: 0 } } });
      }
      if (!this.names) return route.abort();
      return route.fulfill({ json: last === 'attributes' ? attributes : [{ name: 'trip_saved' }] });
    });
    page.on('request', (request) => {
      if (request.method() === 'PUT' && request.url().endsWith('/draft')) this.refused.push(...checkGuideDraft('survey', request.postDataJSON().draft));
    });
    return this;
  }

  targeting = (id = tour) => this.guides.find((entry) => entry.id === id)!.draft['targeting'] as Targeting;
}

const open = async (page: Page, targeting: Partial<Targeting> = {}, change: Partial<AudienceBackend> = {}, id = tour) => {
  const backend = await new AudienceBackend().signIn(page);
  backend.guides = guides().map((entry) => ({ ...entry, draft: { ...entry.draft, targeting: { ...everyone, ...targeting } } }));
  Object.assign(backend, change);
  await page.goto(at(tidemark, `guides/${id}/audience`));
  await expect(page.getByTestId('summary')).toBeVisible();
  return backend;
};
const pageRule = (page: Page, n: number) => page.getByRole('group', { name: `Page rule ${n}`, exact: true });
const userRule = (page: Page, n: number) => page.getByRole('group', { name: `User rule ${n}`, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const says = (page: Page) => page.getByTestId('summary');

test('page rules are made, read back in words and saved', async ({ page }) => {
  const backend = await open(page);
  await expect(says(page)).toContainText('Everyone can see it on every page.');
  await button(page, 'Add page rule').click();
  await expect(pageRule(page, 1)).toContainText('Write a value');
  await pageRule(page, 1).getByLabel('Value').fill('trips');
  await expect(pageRule(page, 1).getByLabel('Value')).toHaveAttribute('aria-invalid', 'true');
  await expect(pageRule(page, 1)).toContainText('A path starts with /');
  await pageRule(page, 1).getByLabel('Value').fill('/trips');
  await button(page, 'Add page rule').click();
  await pageRule(page, 2).getByLabel('Joined with').selectOption('and');
  await pageRule(page, 2).getByLabel('What to compare').selectOption('Address has the parameter');
  await pageRule(page, 2).getByLabel('Value').fill('plan=pro');
  await expect(says(page)).toContainText('on pages where the path starts with /trips and address has the parameter plan=pro.');
  await expect.poll(() => backend.targeting().pages).toEqual([
    { op: 'path_starts_with', value: '/trips', join: 'or' },
    { op: 'has_param', value: 'plan=pro', join: 'and' },
  ]);
  await button(page, 'Remove page rule 1').click();
  await expect(button(page, 'Add page rule')).toBeFocused();
  await expect.poll(() => backend.targeting().pages).toHaveLength(1);
  expect(backend.refused).toEqual([]);
});

test('user rules offer what fits the attribute, and count who matches', async ({ page }) => {
  const backend = await open(page);
  await expect(page.getByText('All 120 users we know match.')).toBeVisible();
  await button(page, 'Add user rule').click();
  const rule = userRule(page, 1);
  await expect(rule.getByLabel('Attribute')).toHaveValue('beta');
  await rule.getByLabel('Value').selectOption('no');
  await expect(page.getByText('7 of the 120 users we know match.')).toBeVisible();
  expect(backend.counted.at(-1)).toEqual({ match: 'all', rules: [{ trait: 'beta', op: 'is', value: false }] });

  await rule.getByLabel('Attribute').fill('seats');
  await rule.getByLabel('Attribute').blur();
  await expect(rule.getByLabel('Comparison').getByRole('option')).toHaveText(['is', 'is not', 'is more than', 'is less than', 'is set', 'is not set']);
  await expect(page.getByText('Finish the rules to see how many users match.')).toBeVisible();
  await rule.getByLabel('Comparison').selectOption('is more than');
  await rule.getByLabel('Value').fill('2.5');
  await rule.getByLabel('Value').blur();
  await expect(says(page)).toContainText('Users whose seats is more than 2.5 can see it');
  // An emptied number comes back: the rule stays one that works.
  await rule.getByLabel('Value').fill('');
  await rule.getByLabel('Value').blur();
  await expect(rule.getByLabel('Value')).toHaveValue('2.5');

  await rule.getByLabel('Attribute').fill('signedUp');
  await rule.getByLabel('Attribute').blur();
  await rule.getByLabel('Value').fill('2026-02-01');
  await rule.getByLabel('Value').blur();
  await expect(rule).toContainText('Compared with the start of that day, in UTC.');
  await expect.poll(() => backend.targeting().people.rules).toEqual([{ trait: 'signedUp', op: 'greater_than', value: '2026-02-01' }]);

  await rule.getByLabel('Attribute').fill('company');
  await rule.getByLabel('Attribute').blur();
  await expect(rule).toContainText('Your site has not sent company yet.');
  await expect(rule.getByLabel('Comparison').getByRole('option')).toHaveCount(9);
  expect(backend.refused).toEqual([]);
});

test('nobody who matches is a warning, and no users at all is not', async ({ page }) => {
  const people: PersonRules = { match: 'all', rules: [{ trait: 'plan', op: 'is', value: 'gold' }] };
  const backend = await open(page, { people }, { matching: 0 });
  await expect(page.locator('app-callout')).toContainText('None of the 120 users we know matches this rule.');
  backend.known = 0;
  await page.reload();
  await expect(page.getByText('Your site has not sent any users yet')).toBeVisible();
  await expect(page.locator('app-callout')).toHaveCount(0);
});

test('contradicting rules show a warning', async ({ page }) => {
  await open(page, {
    pages: [{ op: 'path_is', value: '/a', join: 'and' }, { op: 'path_is', value: '/b', join: 'and' }],
    people: { match: 'all', rules: [{ trait: 'plan', op: 'is', value: 'pro' }, { trait: 'plan', op: 'is', value: 'free' }] },
    startsAt: '2099-02-01T00:00:00Z',
    endsAt: '2099-01-01T00:00:00Z',
  });
  const warnings = page.locator('app-callout');
  await expect(warnings).toHaveText([/No page fits both “\/a” and “\/b”/, /plan cannot be “pro” and also/, /The end has to be after the start/]);
  await pageRule(page, 2).getByLabel('Joined with').selectOption('or');
  await page.getByLabel('Show it to users who match').selectOption('Any of the rules');
  await page.getByLabel('End', { exact: true }).fill('');
  await page.getByLabel('End', { exact: true }).blur();
  await expect(warnings).toHaveCount(0);
});

test('every trigger can be made', async ({ page }) => {
  const backend = await open(page);
  const starts = page.getByLabel('What starts it');
  await starts.selectOption('When your site sends an event');
  await page.getByLabel('Name of the event').fill('trip_deleted');
  await expect(page.getByText('Your site has not sent this event yet.')).toBeVisible();
  await page.getByLabel('Name of the event').fill('trip_saved');
  await expect(page.getByText('Exactly as your code sends it.')).toBeVisible();
  await expect.poll(() => backend.targeting().trigger).toEqual({ type: 'event', name: 'trip_saved' });

  await starts.selectOption('When they click an element');
  await page.getByLabel('Element', { exact: true }).fill('#new[');
  await expect(page.getByText('This is not a CSS selector that browsers know.')).toBeVisible();
  await page.getByLabel('Element', { exact: true }).fill('#new-trip');
  await expect(says(page)).toContainText('It starts when they click the element #new-trip.');
  await starts.selectOption('When an element appears');
  await page.getByLabel('Find the element by').selectOption('data-testid');
  await expect.poll(() => backend.targeting().trigger).toEqual({ type: 'element', element: { selectors: [{ kind: 'testid', value: '#new-trip' }], grade: 'fragile' } });

  await expect(page.getByLabel('Priority')).toBeVisible();
  await starts.selectOption('Only from another guide, a link or your code');
  for (const label of ['Show it again', 'Wait before it shows, in seconds', 'Priority']) await expect(page.getByLabel(label)).toHaveCount(0);
  await expect.poll(() => backend.targeting().trigger).toEqual({ type: 'manual' });
  expect(backend.refused).toEqual([]);
});

test('an element that was picked on the page is kept until another one is chosen', async ({ page }) => {
  const element = { selectors: [{ kind: 'testid' as const, value: 'new' }, { kind: 'role' as const, value: 'button', name: 'New trip' }], grade: 'stable' as const };
  const backend = await open(page, { trigger: { type: 'click', element } });
  await expect(says(page)).toContainText('when they click the “New trip” button');
  await page.getByLabel('What starts it').selectOption('When an element appears');
  await expect.poll(() => backend.targeting().trigger).toEqual({ type: 'element', element });
  await button(page, 'Choose another element: Element').click();
  await expect(page.getByLabel('Element', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Element', { exact: true })).toBeFocused();
});

test('delay and priority take only numbers that the API takes', async ({ page }) => {
  const backend = await open(page);
  const delay = page.getByLabel('Wait before it shows, in seconds');
  await delay.fill('601');
  await delay.blur();
  await expect(page.getByText('Write a whole number from 0 to 600.')).toBeVisible();
  await delay.fill('5');
  await page.getByLabel('Priority').fill('80');
  await page.getByLabel('Priority').blur();
  await page.getByLabel('Show it again').selectOption('Every time');
  await expect(says(page)).toContainText('It starts when the page opens, after 5 seconds.');
  await expect.poll(() => backend.targeting()).toEqual({ ...everyone, delaySeconds: 5, priority: 80, repeat: 'always' });
  expect(backend.refused).toEqual([]);
});

test('dates say their time zone, and can be removed', async ({ page }) => {
  const backend = await open(page);
  const start = page.getByLabel('Start', { exact: true });
  await expect(page.getByText('Your time zone: Africa/Tunis, GMT+01:00.')).toHaveCount(2);
  await start.fill('2099-06-01T09:30');
  await start.blur();
  await expect(says(page)).toContainText('It is live from 1 Jun 2099, 09:30 (Africa/Tunis, GMT+01:00).');
  await expect.poll(() => backend.targeting().startsAt).toBe('2099-06-01T08:30:00.000Z');
  expect(targetingSchema.safeParse(backend.targeting()).success).toBe(true);
  await start.fill('');
  await start.blur();
  await expect.poll(() => backend.targeting()).toEqual(everyone);
});

test('a resource center has no trigger, delay or repeat, and works without suggestions', async ({ page }) => {
  await open(page, { repeat: 'always' }, { names: false }, center);
  await expect(page.getByRole('heading', { name: 'When it shows' })).toHaveCount(0);
  await expect(says(page).getByRole('listitem')).toHaveCount(1);
  await button(page, 'Add user rule').click();
  await userRule(page, 1).getByLabel('Attribute').fill('plan');
  await userRule(page, 1).getByLabel('Value').fill('pro');
  await expect(says(page)).toContainText('Users whose plan is “pro”');
  await expect(userRule(page, 1)).not.toContainText('has not sent');
});

/**
 * A busy page can get the next key press before it has drawn the last change. Here two events come in one task, so
 * that there is certainly no drawing between them.
 */
const inOneGo = (first: Locator, event: 'change' | 'input', value: string, then: Locator, text: string) =>
  then.elementHandle().then((second) =>
    first.evaluate((one, { event, value, second, text }) => {
      (one as HTMLInputElement).value = value;
      one.dispatchEvent(new Event(event));
      (second as HTMLInputElement).value = text;
      second.dispatchEvent(new Event('input'));
    }, { event, value, second: second!, text }),
  );

test('a user rule: what is typed next does not undo a change that is not drawn yet', async ({ page }) => {
  await open(page, {}, { names: false });
  await button(page, 'Add user rule').click();
  const user = userRule(page, 1);
  await inOneGo(user.getByLabel('Attribute'), 'change', 'company', user.getByLabel('Value'), 'Tidemark');
  await expect(says(page)).toContainText('Users whose company is “Tidemark”');
});

test('a page rule: what is typed next does not undo a change that is not drawn yet', async ({ page }) => {
  const backend = await open(page);
  await button(page, 'Add page rule').click();
  const rule = pageRule(page, 1);
  await inOneGo(rule.getByLabel('What to compare'), 'change', 'url_contains', rule.getByLabel('Value'), 'trips');
  await expect.poll(() => backend.targeting().pages).toEqual([{ op: 'url_contains', value: 'trips', join: 'or' }]);
});

test('the trigger: what is typed next does not undo a change that is not drawn yet', async ({ page }) => {
  const backend = await open(page);
  await page.getByLabel('What starts it').selectOption('click');
  await inOneGo(page.getByLabel('Find the element by'), 'change', 'text', page.getByLabel('Element', { exact: true }), 'New trip');
  await expect.poll(() => backend.targeting().trigger).toEqual({ type: 'click', element: { selectors: [{ kind: 'text', value: 'New trip' }], grade: 'fragile' } });
});

for (const [trait, control, type] of [['signedUp', 'INPUT', 'date'], ['beta', 'SELECT', 'select-one'], ['seats', 'INPUT', 'number']] as const) {
  test(`a click from the attribute ${trait} into the value gets the field of its type, with the focus`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    await open(page, { people: { match: 'all', rules: [{ trait: 'plan', op: 'is', value: 'pro' }] } });
    await expect(page.locator('#known-attributes option')).toHaveCount(attributes.length);
    const value = userRule(page, 1).getByLabel('Value');
    await userRule(page, 1).getByLabel('Attribute').fill(trait);
    // The click leaves the attribute and reaches the value before anything is drawn.
    await value.click();
    await expect(value).toHaveJSProperty('tagName', control);
    await expect(value).toHaveJSProperty('type', type);
    await expect(value).toBeFocused();
    expect(errors).toEqual([]);
  });
}

/**
 * Keeps the page from drawing until the function it gives back is called, as on a computer that is busy: what is
 * pressed in between still reaches the old fields. Angular draws from a frame or from a timer without a delay.
 */
const holdDrawing = async (page: Page) => {
  const drawing = await page.evaluateHandle(() => {
    const { setTimeout: later, requestAnimationFrame: frame } = window;
    const waiting: (() => void)[] = [];
    window.setTimeout = ((run: () => void, ms?: number) => (ms ? later(run, ms) : waiting.push(run) && 0)) as typeof window.setTimeout;
    window.requestAnimationFrame = (run) => waiting.push(() => run(performance.now())) && 0;
    return () => {
      Object.assign(window, { setTimeout: later, requestAnimationFrame: frame });
      for (const run of waiting) later(run);
    };
  });
  return () => drawing.evaluate((draw) => draw());
};

/** Clicks into the value and presses a key at once, with nothing drawn in between. */
const clickAndPress = async (page: Page, value: Locator, key: string) => {
  const box = (await value.boundingBox())!;
  const draw = await holdDrawing(page);
  await page.mouse.click(box.x + 20, box.y + box.height / 2);
  await page.keyboard.press(key);
  await draw();
};

const openRule = async (page: Page, rule: PersonRules['rules'][number]) => {
  const backend = await open(page, { people: { match: 'all', rules: [rule] } });
  await expect(page.locator('#known-attributes option')).toHaveCount(attributes.length);
  return backend;
};

test('the focus that somebody moved on stays there when the field is swapped', async ({ page }) => {
  await openRule(page, { trait: 'plan', op: 'is', value: 'pro' });
  await userRule(page, 1).getByLabel('Attribute').fill('signedUp');
  const value = userRule(page, 1).getByLabel('Value');
  await clickAndPress(page, value, 'Tab');
  await expect(value).toHaveJSProperty('type', 'date');
  await expect(button(page, 'Remove user rule 1')).toBeFocused();
});

/** The day that the dashboard starts a date rule with. */
const today = () => new Date().toISOString().slice(0, 10);
const swaps: [PersonRules['rules'][number], string, string, string, () => PersonRules['rules'][number]][] = [
  [{ trait: 'plan', op: 'is', value: 'pro' }, 'signedUp', 'x', 'date', () => ({ trait: 'signedUp', op: 'greater_than', value: today() })],
  [{ trait: 'beta', op: 'is', value: true }, 'plan', 'n', 'text', () => ({ trait: 'plan', op: 'is', value: '' })],
  [{ trait: 'seats', op: 'is', value: 5 }, 'plan', 'ArrowUp', 'text', () => ({ trait: 'plan', op: 'is', value: '' })],
  [{ trait: 'signedUp', op: 'greater_than', value: '2026-01-02' }, 'plan', 'ArrowUp', 'text', () => ({ trait: 'plan', op: 'is', value: '' })],
];
for (const [rule, trait, key, type, saved] of swaps) {
  test(`a key that reaches the old field of ${rule.trait} writes nothing into ${trait}`, async ({ page }) => {
    const backend = await openRule(page, rule);
    await userRule(page, 1).getByLabel('Attribute').fill(trait);
    const value = userRule(page, 1).getByLabel('Value');
    await clickAndPress(page, value, key);
    await expect(value).toHaveJSProperty('type', type);
    await expect.poll(() => backend.targeting().people.rules).toEqual([saved()]);
  });
}

for (const [from, trigger, field] of [
  ['an event', { type: 'event', name: 'trip_saved' }, 'Name of the event'],
  ['an element', { type: 'click', element: { selectors: [{ kind: 'text', value: 'New trip' }], grade: 'fragile' } }, 'Element'],
] as const) {
  test(`a key that reaches the field of ${from} after another trigger was chosen changes nothing`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (message) => message.type() === 'error' && message.text().includes('TypeError') && errors.push(message.text()));
    const backend = await open(page, { trigger });
    const old = page.getByLabel(field, { exact: true });
    const draw = await holdDrawing(page);
    await page.getByLabel('What starts it').selectOption('page_load');
    await old.press('x');
    await draw();
    await expect(old).toHaveCount(0);
    await expect(page.locator('app-guide-page span[role=status]')).toContainText('Saved');
    expect(backend.targeting().trigger).toEqual({ type: 'page_load' });
    expect(errors).toEqual([]);
  });
}

test('a typed value has to fit also when its comparison is changed after the type arrived', async ({ page }) => {
  const { backend, answer } = await openWithLateTypes(page);
  await button(page, 'Add user rule').click();
  const rule = userRule(page, 1);
  await rule.getByLabel('Attribute').fill('seats');
  await rule.getByLabel('Comparison').selectOption('contains');
  await rule.getByLabel('Value').fill('abc');
  await rule.getByLabel('Value').blur();
  answer();
  await expect(page.locator('#known-attributes option')).toHaveCount(attributes.length);
  await rule.getByLabel('Comparison').selectOption('is');
  await expect(rule).toContainText('Write a number, like 12.');
  await expect.poll(() => backend.targeting().people.rules).toEqual([{ trait: 'seats', op: 'is', value: '' }]);
});

test('a newer version of the rules lets go of the field that had the focus', async ({ page }) => {
  const backend = await open(page, { people: { match: 'all', rules: [{ trait: 'seats', op: 'is', value: 1 }] } });
  const theirs = backend.guides[0]!;
  theirs.revision++;
  theirs.draft = { ...theirs.draft, targeting: { ...everyone, people: { match: 'all', rules: [{ trait: 'plan', op: 'is', value: 'pro' }] } } };
  await button(page, 'Add page rule').click();
  await expect(button(page, 'Load their version')).toBeVisible();
  const value = userRule(page, 1).getByLabel('Value');
  await value.focus();
  // Pressed without taking the focus, as anything that changes the draft by itself would.
  await button(page, 'Load their version').evaluate((el: HTMLElement) => el.click());
  await expect(value).toHaveValue('pro');
});

test('a newer version without the rule that was being typed in causes no error', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && message.text().includes('TypeError') && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(error.message));
  const backend = await open(page, { people: { match: 'all', rules: [{ trait: 'seats', op: 'is', value: 1 }] } });
  const theirs = backend.guides[0]!;
  theirs.revision++;
  theirs.draft = { ...theirs.draft, targeting: everyone };
  await button(page, 'Add page rule').click();
  await expect(button(page, 'Load their version')).toBeVisible();
  const value = userRule(page, 1).getByLabel('Value');
  // Typed and not left, so the field still owes its `change`, which comes as it is removed.
  await value.press('5');
  await button(page, 'Load their version').evaluate((el: HTMLElement) => el.click());
  await expect(userRule(page, 1)).toHaveCount(0);
  expect(errors).toEqual([]);
});

/** The attributes are answered when the test says so. */
const openWithLateTypes = async (page: Page, rules: PersonRules['rules'] = [], id = tour) => {
  let answer!: () => void;
  const answered = new Promise<void>((done) => (answer = done));
  const backend = await new AudienceBackend().signIn(page);
  backend.guides = guides().map((entry) => ({ ...entry, draft: { ...entry.draft, targeting: { ...everyone, people: { match: 'all', rules } } } }));
  await page.route('**/people/attributes', async (route) => {
    await answered;
    await route.fulfill({ json: attributes });
  });
  await page.goto(at(tidemark, `guides/${id}/audience`));
  await expect(page.getByTestId('summary')).toBeVisible();
  return { backend, answer };
};

for (const [trait, typed, more, saved, type] of [['seats', '1', '2', 12, 'number'], ['beta', 'tru', 'e', true, null]] as const) {
  test(`the type of ${trait} arrives while its value is typed: the field stays until it is left`, async ({ page }) => {
    const { backend, answer } = await openWithLateTypes(page);
    await button(page, 'Add user rule').click();
    const value = userRule(page, 1).getByLabel('Value');
    await userRule(page, 1).getByLabel('Attribute').fill(trait);
    await value.pressSequentially(typed);
    answer();
    await expect(page.locator('#known-attributes option')).toHaveCount(attributes.length);
    await expect(value).toBeFocused();
    await page.keyboard.type(more);
    await expect(value).toHaveValue(`${typed}${more}`);
    await value.blur();
    await expect.poll(() => backend.targeting().people.rules).toEqual([{ trait, op: 'is', value: saved }]);
    if (type) await expect(value).toHaveAttribute('type', type);
    else await expect(value).toHaveValue('true');
  });
}

test('a number or yes and no that was typed and does not fit says what to write', async ({ page }) => {
  const { answer } = await openWithLateTypes(page);
  for (const [n, trait] of [[1, 'seats'], [2, 'beta']] as const) {
    await button(page, 'Add user rule').click();
    await userRule(page, n).getByLabel('Attribute').fill(trait);
    await userRule(page, n).getByLabel('Value').fill('0x10');
    await userRule(page, n).getByLabel('Value').blur();
  }
  answer();
  await expect(userRule(page, 1).getByLabel('Value')).toHaveAccessibleDescription(/^Write a number, like 12\./);
  await expect(userRule(page, 2).getByLabel('Value')).toHaveAccessibleDescription(/^Choose yes or no\./);
  await expect(userRule(page, 2).getByLabel('Value')).toHaveValue('');
});

test('a number too long to be kept exactly is not taken from the number field', async ({ page }) => {
  const backend = await open(page, { people: { match: 'all', rules: [{ trait: 'seats', op: 'is', value: 3 }] } });
  const value = userRule(page, 1).getByLabel('Value');
  await expect(value).toHaveAttribute('type', 'number');
  await value.fill('9007199254740993');
  await value.blur();
  await expect(value).toHaveValue('3');
  expect(backend.targeting().people.rules).toEqual([{ trait: 'seats', op: 'is', value: 3 }]);
});

test('a value that was left before its type arrived takes the type then', async ({ page }) => {
  const { backend, answer } = await openWithLateTypes(page);
  await button(page, 'Add user rule').click();
  await userRule(page, 1).getByLabel('Attribute').fill('seats');
  await userRule(page, 1).getByLabel('Value').fill('3');
  await userRule(page, 1).getByLabel('Value').blur();
  answer();
  await expect.poll(() => backend.targeting().people.rules).toEqual([{ trait: 'seats', op: 'is', value: 3 }]);
});

test('opening the tab changes no saved rule, and only marks a value that does not fit', async ({ page }) => {
  const rules: PersonRules['rules'] = [
    { trait: 'seats', op: 'is', value: '1' },
    { trait: 'seats', op: 'is_not', value: 'abc' },
    { trait: 'beta', op: 'is', value: 'maybe' },
    { trait: 'beta', op: 'is', value: 'true' },
    { trait: 'seats', op: 'is', value: '0x10' },
  ];
  const published = '00000000-0000-0000-0000-0000000000a2';
  const saves: string[] = [];
  page.on('request', (request) => request.method() === 'PUT' && saves.push(request.url()));
  const { backend, answer } = await openWithLateTypes(page, rules, published);
  answer();
  await expect(userRule(page, 2)).toContainText('“abc” is not a number. Write a number, like 12.');
  await expect(userRule(page, 3)).toContainText('“maybe” is not yes or no. Write yes or no.');
  await expect(userRule(page, 3).getByLabel('Value')).toHaveAccessibleDescription('“maybe” is not yes or no. Write yes or no.');
  await expect(userRule(page, 5).getByLabel('Value')).toHaveValue('0x10');
  await expect(userRule(page, 5)).toContainText('“0x10” is not a number.');
  for (const n of [1, 4]) await expect(userRule(page, n).locator('.hint')).toHaveCount(0);
  await expect(userRule(page, 2).getByLabel('Value')).toHaveValue('abc');
  // Going through a field is not typing in it.
  await userRule(page, 2).getByLabel('Value').focus();
  await userRule(page, 2).getByLabel('Value').blur();
  await expect(userRule(page, 2).getByLabel('Value')).toHaveValue('abc');
  await expect(page.locator('app-guide-page span[role=status]')).toContainText('Saved');
  await expect(button(page, 'Published')).toBeDisabled();
  expect(backend.targeting(published).people.rules).toEqual(rules);
  expect(saves).toEqual([]);

  // Typed now, it is treated like any typed value.
  await userRule(page, 2).getByLabel('Value').fill('5');
  await userRule(page, 2).getByLabel('Value').blur();
  await expect.poll(() => backend.targeting(published).people.rules).toEqual([rules[0], { trait: 'seats', op: 'is_not', value: 5 }, rules[2], rules[3], rules[4]]);
});

const full: Partial<Targeting> = {
  pages: [{ op: 'path_is', value: '/a', join: 'and' }, { op: 'path_is', value: '/b', join: 'and' }, { op: 'url_matches', value: '(a+)+', join: 'or' }],
  people: { match: 'all', rules: [{ trait: 'plan', op: 'contains', value: 'pro' }, { trait: 'seats', op: 'less_than', value: 3 }, { trait: 'signedUp', op: 'less_than', value: '2026-01-01T10:00:00Z' }, { trait: 'beta', op: 'is', value: true }, { trait: '', op: 'is_set' }] },
  trigger: { type: 'click', element: { selectors: [{ kind: 'css', value: '#a[' }], grade: 'fragile' } },
  endsAt: '2020-01-01T00:00:00Z',
};
for (const width of [390, 1280]) {
  test(`fits and has no accessibility problems at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const targeting of [full, { trigger: { type: 'event', name: '' } } satisfies Partial<Targeting>]) {
      await open(page, targeting);
      await expect(page.getByText(/Finish the rules|All 120/)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((found) => [found.id, ...found.nodes.map((node) => node.html)])).toEqual([]);
    }
  });
}
