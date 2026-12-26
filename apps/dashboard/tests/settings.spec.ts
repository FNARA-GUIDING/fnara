import AxeBuilder from './axe';
import { expect, test, type Page } from '@playwright/test';
import { Backend, at, staging, tidemark, user } from './backend';

const lina = { accountId: user.id, email: user.email, name: 'Lina Haddad', role: 'owner' };
const omar = { accountId: '00000000-0000-0000-0000-0000000000d2', email: 'omar@tidemark.example', name: 'Omar Saleh', role: 'editor' };
const publicKey = { kind: 'public', value: 'pk_current', createdAt: '2026-12-01T10:00:00.000Z', validUntil: null as string | null };

/** The part of the API behind the settings. `sent` has every change that was asked for. */
class SettingsBackend extends Backend {
  members = [lina, omar];
  invitations = [{ id: '00000000-0000-0000-0000-0000000000e1', email: 'sara@tidemark.example', role: 'editor', expiresAt: '2020-01-01T00:00:00.000Z' }];
  websites = {
    allowed: [{ origin: 'https://app.tidemark.example', createdAt: '2026-12-01T10:00:00.000Z' }],
    turnedAway: [{ origin: 'https://shop.tidemark.example', count: 12, firstSeenAt: '2026-12-02T10:00:00.000Z', lastSeenAt: '2026-12-03T10:00:00.000Z' }],
  };
  keys: (Omit<typeof publicKey, 'value'> & { value: string | null })[] = [publicKey];
  refuse?: { code: string; message: string };
  readonly sent: string[] = [];

  override async signIn(page: Page): Promise<this> {
    await super.signIn(page);
    await page.route('http://localhost:3000/v1/projects/*{,/**}', async (route) => {
      const request = route.request();
      const { pathname, search } = new URL(request.url());
      const rest = pathname.split('/').slice(4).join('/');
      const method = request.method();
      const body = request.postDataJSON();
      if (this.down) return route.abort();
      if (method !== 'GET') {
        this.sent.push([method, rest + decodeURIComponent(search), body && JSON.stringify(body)].filter(Boolean).join(' '));
        if (this.refuse) return route.fulfill({ status: 409, json: { ...this.refuse, fields: [], requestId: 'r' } });
      }
      if (method === 'GET' && rest === 'members') return route.fulfill({ json: this.members });
      if (method === 'GET' && rest === 'invitations') return route.fulfill({ json: this.invitations });
      if (method === 'GET' && rest === 'websites') return route.fulfill({ json: this.websites });
      if (method === 'GET' && rest === 'keys') return route.fulfill({ json: this.keys });
      if (method === 'PATCH' && rest === '') {
        this.workspaces = this.workspaces.map((workspace) => ({ ...workspace, name: body.name }));
        return route.fulfill({ json: { id: tidemark.id, name: body.name, role: 'owner' } });
      }
      if (method === 'DELETE' && rest === '') this.workspaces = this.workspaces.filter(({ id }) => !pathname.includes(id));
      if (method === 'POST' && rest === 'leave') this.workspaces = this.workspaces.filter(({ id }) => !pathname.includes(id));
      if (method === 'POST' && rest === 'websites') {
        this.websites = { allowed: [...this.websites.allowed, { origin: body.origin, createdAt: '2026-12-24T10:00:00.000Z' }], turnedAway: this.websites.turnedAway.filter(({ origin }) => origin !== body.origin) };
        return route.fulfill({ status: 201, json: this.websites.allowed.at(-1) });
      }
      if (method === 'DELETE' && rest === 'websites') this.websites = { ...this.websites, allowed: [] };
      if (method === 'POST' && rest === 'keys') {
        const made = { kind: body.kind, value: `${body.kind === 'public' ? 'pk' : 'sk'}_new`, createdAt: '2026-12-24T10:00:00.000Z', validUntil: null };
        const old = this.keys.map((key) => (key.kind === body.kind ? { ...key, validUntil: '2026-12-31T10:00:00.000Z' } : key));
        this.keys = [{ ...made, value: body.kind === 'public' ? made.value : null }, ...old];
        return route.fulfill({ status: 201, json: made });
      }
      return method === 'GET' ? route.fallback() : route.fulfill({ status: 204 });
    });
    return this;
  }
}

const open = async (page: Page, tab = '') => {
  const backend = await new SettingsBackend().signIn(page);
  await page.goto(at(tidemark, `settings${tab}`));
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  return backend;
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const dialog = (page: Page) => page.locator('dialog[open]');

test('the name is saved, and the sidebar has it at once', async ({ page }) => {
  const backend = await open(page);
  const name = page.getByLabel('Name', { exact: true });
  await expect(name).toHaveValue('Tidemark');
  await name.fill('  ');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Give the workspace a name.')).toBeVisible();
  await expect(name).toBeFocused();
  expect(backend.sent).toEqual([]);
  await name.fill('Tidemark app');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /^Workspace: Tidemark app/ })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Name saved');
});

test('a workspace is deleted after typing its name, and another one opens', async ({ page }) => {
  const backend = await new SettingsBackend().signIn(page);
  backend.workspaces = [tidemark, staging];
  await page.goto(at(tidemark, 'settings'));
  await button(page, 'Delete workspace').click();
  const confirm = dialog(page).getByRole('button', { name: 'Delete workspace' });
  await expect(confirm).toBeDisabled();
  await page.keyboard.type('Tidemark');
  await expect(confirm).toBeEnabled();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(at(staging));
  // The search is from the overview that opens: it asks whether there are people.
  await expect.poll(() => backend.sent).toEqual(['DELETE', 'POST people/search {}']);
  await expect(page.getByRole('heading', { name: 'You have no access to this workspace' })).toHaveCount(0);
});

test('editors do not see what only owners may do', async ({ page }) => {
  const backend = await new SettingsBackend().signIn(page);
  backend.workspaces = [{ ...tidemark, role: 'editor' }];
  backend.members = [{ ...lina, role: 'editor' }, { ...omar, role: 'owner' }];
  await page.goto(at(tidemark, 'settings'));
  await expect(button(page, 'Save name')).toBeVisible();
  await expect(button(page, 'Delete workspace')).toHaveCount(0);

  await page.getByRole('link', { name: 'Team' }).click();
  await expect(button(page, 'Leave workspace')).toBeVisible();
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(button(page, 'Remove Omar Saleh')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Invitations' })).toHaveCount(0);

  await page.getByRole('link', { name: 'Keys' }).click();
  await expect(page.getByRole('textbox', { name: 'Public key' })).toHaveValue('pk_current');
  await expect(page.getByRole('button', { name: /secret|Replace/ })).toHaveCount(0);
  await expect(page.getByText('Only owners of the workspace can replace keys.')).toBeVisible();
});

test('a website is added, allowed from the notice, and removed after saying what stops', async ({ page }) => {
  const backend = await open(page, '/websites');
  await expect(page.getByText(/12 requests refused/)).toBeVisible();
  const field = page.getByLabel('Add a website');
  await field.fill('https://*.com');
  await page.keyboard.press('Enter');
  await expect(page.getByText('This would allow far too many websites.')).toBeVisible();
  await expect(field).toBeFocused();
  await field.fill('docs.tidemark.example/start');
  await page.keyboard.press('Enter');
  await expect(button(page, 'Remove docs.tidemark.example')).toBeVisible();
  await expect(field).toHaveValue('');

  await button(page, 'Allow shop.tidemark.example').click();
  await expect(button(page, 'Remove shop.tidemark.example')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Turned away' })).toHaveCount(0);

  await button(page, 'Remove app.tidemark.example').click();
  await expect(dialog(page)).toContainText('app.tidemark.example: within a minute we stop counting');
  await expect(dialog(page)).toContainText('Guides keep showing there until you take the snippet off the site.');
  await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog(page).getByRole('button', { name: 'Remove website' }).click();
  await expect(page.getByText('No website is allowed')).toBeVisible();
  expect(backend.sent).toEqual([
    'POST websites {"origin":"https://docs.tidemark.example"}',
    'POST websites {"origin":"https://shop.tidemark.example"}',
    'DELETE websites?origin=https://app.tidemark.example',
  ]);
});

test('members and invitations', async ({ page }) => {
  const backend = await open(page, '/team');
  // The only owner stays one.
  await expect(page.getByRole('combobox', { name: 'Role of Lina Haddad' })).toHaveCount(0);
  await expect(button(page, 'Leave workspace')).toHaveCount(0);
  await expect(page.getByText('Expired', { exact: true })).toBeVisible();

  await page.getByLabel('Email').fill('nobody');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Write an email address, like sara@acme.com.')).toBeVisible();
  await page.getByLabel('Email').fill('Noor@tidemark.example');
  await page.getByLabel('Role', { exact: true }).selectOption('owner');
  await button(page, 'Send invitation').click();
  await expect(page.getByRole('status')).toContainText('Invitation sent to noor@tidemark.example');
  await expect(page.getByLabel('Email')).toHaveValue('');

  // What the API refuses is explained, and the list shows the role that counts.
  const role = page.getByRole('combobox', { name: 'Role of Omar Saleh' });
  backend.refuse = { code: 'conflict', message: 'A workspace needs an owner.' };
  await role.selectOption('owner');
  await expect(page.getByRole('alert')).toContainText('A workspace needs an owner.');
  await expect(role).toHaveValue('editor');
  backend.refuse = undefined;

  await button(page, 'Remove Omar Saleh').click();
  await dialog(page).getByRole('button', { name: 'Remove member' }).click();
  await expect(page.getByRole('status')).toContainText('Omar Saleh is removed');
  expect(backend.sent).toEqual([
    'POST invitations {"email":"noor@tidemark.example","role":"owner"}',
    `PATCH members/${omar.accountId} {"role":"owner"}`,
    `DELETE members/${omar.accountId}`,
  ]);
});

test('somebody leaves, and lands in what is left', async ({ page }) => {
  const backend = await new SettingsBackend().signIn(page);
  backend.members = [lina, { ...omar, role: 'owner' }];
  await page.goto(at(tidemark, 'settings/team'));
  await button(page, 'Leave workspace').click();
  await dialog(page).getByRole('button', { name: 'Leave workspace' }).click();
  await expect(page).toHaveURL('/welcome');
  expect(backend.sent).toEqual(['POST leave']);
});

test('replacing a key says when the old one stops, and a secret is shown once', async ({ page }) => {
  const backend = await open(page, '/keys');
  await button(page, 'Replace public key').click();
  await expect(dialog(page).getByRole('combobox')).toBeFocused();
  await expect(dialog(page)).toContainText('After 7 days, sites that still have the old key stop sending results');
  await dialog(page).getByRole('combobox').selectOption({ label: 'Stop it now' });
  await expect(dialog(page)).toContainText('Within a minute, sites');
  await dialog(page).getByRole('button', { name: 'Replace key' }).click();
  await expect(page.getByRole('textbox', { name: 'Public key' })).toHaveValue('pk_new');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByText('pk_current')).toBeVisible();

  await button(page, 'Make signing secret').click();
  await expect(dialog(page)).toContainText('Without the hash, we store nothing about them.');
  await dialog(page).getByRole('button', { name: 'Make secret' }).click();
  await expect(page.getByRole('textbox', { name: 'Signing secret' })).toHaveValue('sk_new');
  // Copied by hand counts too.
  await page.getByRole('textbox', { name: 'Signing secret' }).press('ControlOrMeta+c');
  await page.reload();
  await expect(button(page, 'Replace signing secret')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Signing secret' })).toHaveCount(0);
  expect(backend.sent).toEqual(['POST keys {"kind":"public","keepOldForDays":0}', 'POST keys {"kind":"signing","keepOldForDays":0}']);
});

const makeSecret = async (page: Page) => {
  await button(page, 'Make signing secret').click();
  await dialog(page).getByRole('button', { name: 'Make secret' }).click();
};
const shownSecret = (page: Page) => page.getByRole('textbox', { name: 'Signing secret' });

test('a new secret is shown, also when its dialog is closed before the answer comes', async ({ page }) => {
  const backend = await new SettingsBackend().signIn(page);
  backend.keys = [publicKey, { ...publicKey, kind: 'signing', value: null }];
  await page.goto(at(tidemark, 'settings/keys'));
  let answer = () => {};
  const waiting = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/v1/projects/*/keys', async (route) => {
    if (route.request().method() === 'POST') await waiting;
    return route.fallback();
  });
  await button(page, 'Replace signing secret').click();
  await dialog(page).getByRole('button', { name: 'Replace secret' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  answer();
  await expect(shownSecret(page)).toHaveValue('sk_new');
});

test('a new secret stays on the page when the list of keys cannot be loaded', async ({ page }) => {
  const backend = await open(page, '/keys');
  await page.route('**/v1/projects/*/keys', async (route) => {
    if (route.request().method() === 'POST') await route.fallback();
    else await route.abort();
  });
  await makeSecret(page);
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(shownSecret(page)).toHaveValue('sk_new');
  expect(backend.sent).toHaveLength(1);
});

test('a secret whose answer got lost is not called missing', async ({ page }) => {
  const backend = await open(page, '/keys');
  await page.route('**/v1/projects/*/keys', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    backend.keys = [publicKey, { ...publicKey, kind: 'signing', value: null }];
    return route.abort();
  });
  await makeSecret(page);
  await expect(page.getByRole('alert')).toContainText('It may have been made anyway');
  await expect(page.getByText('In use since 1 Dec 2026.')).toBeVisible();
  await expect(button(page, 'Replace signing secret')).toBeVisible();
});

test('leaving asks first while a new secret is not copied', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, '/keys');
  await makeSecret(page);
  await expect(shownSecret(page)).toHaveValue('sk_new');
  const team = page.getByRole('link', { name: 'Team', exact: true });
  await team.click();
  await expect(dialog(page)).toContainText('We show it only once.');
  await page.keyboard.press('Escape');
  await expect(shownSecret(page)).toHaveValue('sk_new');
  await button(page, 'Copy Signing secret').click();
  await expect(page.getByRole('status')).toContainText('Signing secret copied');
  await team.click();
  await expect(page).toHaveURL(at(tidemark, 'settings/team'));
});

for (const width of [390, 1280]) {
  for (const tab of ['', '/websites', '/team', '/keys']) {
    test(`settings${tab} fits and has no accessibility problems at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const long = 'a-very-long-name-that-goes-on.for-an-app.tidemark.example';
      const backend = await new SettingsBackend().signIn(page);
      backend.websites.allowed.push({ origin: `https://${long}`, createdAt: '2026-12-01T10:00:00.000Z' });
      backend.members.push({ ...omar, accountId: 'x', name: 'Somebody Withaverylongnamethatdoesnotbreak', email: `somebody@${long}` });
      backend.keys = [publicKey, { ...publicKey, value: `pk_${'x'.repeat(32)}`, validUntil: '2026-12-31T10:00:00.000Z' }];
      await page.goto(at(tidemark, `settings${tab}`));
      await expect(page.getByRole('main').getByRole('button').first()).toBeVisible();
      await expect(page.getByText('Loading…')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => [id, ...nodes.map((node) => node.html)])).toEqual([]);
    });
  }
}
