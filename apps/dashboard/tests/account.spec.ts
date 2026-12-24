import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { Backend, at, staging, tidemark, user } from './backend';

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const session = { access_token: 'a.e30.c', token_type: 'bearer', expires_in: 3600, refresh_token: 'r', user };

/** Where the link of the email leads. */
const RECOVERY = '/reset-password#access_token=a.e30.c&expires_in=3600&refresh_token=r&token_type=bearer&type=recovery';

/** With it, Supabase says that `code` is a word and not the status. */
const errorHeaders = { 'x-supabase-api-version': '2024-01-01', 'access-control-allow-origin': '*', 'access-control-expose-headers': 'x-supabase-api-version' };

/** Answers `PUT /user`, which saves a name or password, and keeps what was sent. */
const saveUser = async (page: Page) => {
  const sent: unknown[] = [];
  await page.route('**/auth/v1/user*', (route) => {
    const body = route.request().postDataJSON();
    if (body) sent.push(body);
    return route.fulfill({ json: { ...user, user_metadata: { ...user.user_metadata, ...body?.data } } });
  });
  return sent;
};

test('forgot password says the same with an account, without one, and when Supabase refuses', async ({ page }) => {
  const answers = [
    { json: {} },
    // Supabase only counts emails to addresses that have an account.
    { status: 429, headers: errorHeaders, json: { code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 50 seconds.' } },
    { status: 500, headers: errorHeaders, json: { code: 'unexpected_failure', message: 'Error sending recovery email' } },
  ];
  const texts: string[] = [];
  let sent: URL | undefined;
  for (const answer of answers) {
    await page.unrouteAll();
    await page.route('**/auth/v1/recover*', (route) => {
      sent = new URL(route.request().url());
      return route.fulfill(answer);
    });
    await page.goto('/signin');
    await page.getByRole('link', { name: 'Forgot your password?' }).click();
    await expect(heading(page, 'Forgot your password?')).toBeVisible();
    await page.getByLabel('Email').fill('lina@tidemark.example');
    await page.keyboard.press('Enter');
    await expect(heading(page, 'Check your email')).toBeVisible();
    texts.push(await page.getByRole('main').innerText());
  }
  expect(new Set(texts).size).toBe(1);
  expect(texts[0]).toContain('If there is an account for this address');
  expect(sent?.searchParams.get('redirect_to')).toMatch(/\/reset-password$/);
});

test('forgot password explains a wrong address and a missing network', async ({ page }) => {
  await page.route('**/auth/v1/recover*', (route) => route.abort());
  await page.goto('/forgot-password');
  await button(page, 'Send link').click();
  await expect(page.getByRole('alert')).toHaveText('Enter your email.');
  await page.getByLabel('Email').fill('lina@tidemark.example');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('We could not reach the server.');
});

test('the link from the email leads to a new password', async ({ page }) => {
  await new Backend().answer(page);
  const sent = await saveUser(page);
  await page.goto(RECOVERY);
  await expect(heading(page, 'Choose a new password')).toBeVisible();
  await expect(page.getByText('For lina@tidemark.example.')).toBeVisible();
  expect(page.url()).not.toContain('access_token');
  await page.getByLabel('New password').fill('short');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Choose a password with at least 8 characters.');
  await page.getByLabel('New password').fill('long enough');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(at(tidemark));
  await expect(page.getByRole('status')).toContainText('Your new password is saved');
  expect(sent).toEqual([expect.objectContaining({ password: 'long enough' })]);
});

test('an old link does not change the password of whoever is signed in', async ({ page }) => {
  await new Backend().signIn(page);
  await page.goto('/reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
  await expect(heading(page, 'This link does not work')).toBeVisible();
  await expect(page.getByLabel('New password')).toHaveCount(0);
  await page.getByRole('link', { name: 'Send a new link' }).click();
  await expect(page).toHaveURL('/forgot-password');
});

test('being signed in is not enough to choose a new password', async ({ page }) => {
  await new Backend().signIn(page);
  await page.goto('/reset-password');
  await expect(heading(page, 'This link does not work')).toBeVisible();
  await expect(page.getByLabel('New password')).toHaveCount(0);
});

test('the link still works after a reload, and only until the password is saved', async ({ page }) => {
  await new Backend().answer(page);
  await saveUser(page);
  await page.goto(RECOVERY);
  await expect(heading(page, 'Choose a new password')).toBeVisible();
  await page.reload();
  await page.evaluate(() => {
    new MutationObserver(() => document.body.innerText.includes('This link does not work') && document.documentElement.setAttribute('data-flash', '')).observe(document.body, { childList: true, subtree: true });
  });
  await page.getByLabel('New password').fill('long enough');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(at(tidemark));
  // Not even for a moment, on the way to the next page.
  await expect(page.locator('html')).not.toHaveAttribute('data-flash');
  await page.goto('/reset-password');
  await expect(heading(page, 'This link does not work')).toBeVisible();
});

test('forgot password says so when this browser asked too often', async ({ page }) => {
  await page.route('**/auth/v1/recover*', (route) =>
    route.fulfill({ status: 429, headers: errorHeaders, json: { code: 'over_request_rate_limit', message: 'Request rate limit reached' } }),
  );
  await page.goto('/forgot-password');
  await page.getByLabel('Email').fill('lina@tidemark.example');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Too many tries. Wait a few minutes, then try again.');
});

test('an invitation whose answer got lost still leads to the workspace', async ({ page }) => {
  const backend = await new Backend().signIn(page);
  let tries = 0;
  await page.route('http://localhost:3000/v1/invitations/accept', (route) => {
    backend.workspaces = [tidemark, staging];
    if (tries++ === 0) return route.abort();
    return route.fulfill({ status: 409, json: { code: 'conflict', message: 'This invitation was already used.', fields: [], requestId: 'r' } });
  });
  await page.goto('/invitation#token=s3cret');
  await button(page, 'Accept invitation').click();
  await expect(page.getByRole('alert')).toContainText('We could not reach the server.');
  await button(page, 'Accept invitation').click();
  await expect(page.getByRole('alert')).toHaveText('This invitation was already used.');
  await page.getByRole('link', { name: 'Go to your workspaces' }).click();
  await expect(page.getByRole('link', { name: /Tidemark staging/ })).toBeVisible();
});

test('an invitation waits for the sign-in, and its secret stays out of every address', async ({ page }) => {
  const backend = await new Backend().answer(page);
  let token: string | undefined;
  await page.route('http://localhost:3000/v1/invitations/accept', (route) => {
    token = route.request().postDataJSON().token;
    backend.workspaces = [tidemark, staging];
    return route.fulfill({ json: { id: staging.id, name: staging.name, role: 'editor' } });
  });
  const addresses: string[] = [];
  page.on('request', (request) => addresses.push(request.url()));
  page.on('framenavigated', (frame) => addresses.push(frame.url()));

  await page.goto('/invitation#token=s3cret');
  await expect(heading(page, 'You are invited to a workspace')).toBeVisible();
  await expect(page).toHaveURL('/invitation');
  addresses.length = 0;
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(heading(page, 'Sign in')).toBeVisible();
  await page.getByLabel('Email').fill('lina@tidemark.example');
  await page.getByLabel('Password').fill('password123');
  await page.keyboard.press('Enter');
  await expect(page.getByText('You are signed in as lina@tidemark.example.')).toBeVisible();
  // Nobody joins by only opening a link.
  expect(token).toBeUndefined();
  await button(page, 'Accept invitation').click();
  await expect(page).toHaveURL(at(staging));
  await expect(page.getByRole('status')).toContainText('You joined Tidemark staging');
  await expect(page.getByRole('button', { name: /^Workspace: Tidemark staging/ })).toBeVisible();
  expect(token).toBe('s3cret');
  expect(addresses.filter((address) => address.includes('s3cret'))).toEqual([]);

  await page.goto('/invitation');
  await expect(heading(page, 'This invitation link is not complete')).toBeVisible();
});

test('an invitation for another address says so, and offers another account', async ({ page }) => {
  await new Backend().signIn(page);
  const message = 'This invitation is for another email address. Sign in with the address that received it.';
  await page.route('http://localhost:3000/v1/invitations/accept', (route) => route.fulfill({ status: 403, json: { code: 'forbidden', message, fields: [] } }));
  await page.goto('/invitation#token=s3cret');
  await button(page, 'Accept invitation').click();
  await expect(page.getByRole('alert')).toHaveText(message);
  await button(page, 'Use another account').click();
  await expect(page).toHaveURL('/signin?returnUrl=%2Finvitation');
});

test('name and password are changed from the account menu', async ({ page }) => {
  await new Backend().signIn(page);
  const sent = await saveUser(page);
  await page.route('**/auth/v1/token*', (route) =>
    route.fulfill(route.request().postDataJSON().password === 'password123' ? { json: session } : { status: 400, headers: errorHeaders, json: { code: 'invalid_credentials', message: 'Invalid login credentials' } }),
  );
  await page.goto(at(tidemark));
  await button(page, 'Account: Lina Haddad').click();
  await page.getByRole('menuitem', { name: 'Your account' }).click();
  await expect(heading(page, 'Your account')).toBeVisible();

  const name = page.getByLabel('Your name');
  await name.fill(' ');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Write your name.')).toBeVisible();
  await name.fill(' Lina H. ');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('Name saved');

  await page.getByLabel('Current password').fill('wrong');
  await page.getByLabel('New password').fill('long enough');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('The current password is not right.');
  await page.getByLabel('Current password').fill('password123');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('Password changed');
  await expect(page.getByLabel('New password')).toHaveValue('');
  expect(sent).toEqual([expect.objectContaining({ data: { name: 'Lina H.' } }), expect.objectContaining({ password: 'long enough' })]);

  await page.getByRole('link', { name: 'Back to your workspace' }).click();
  await expect(page).toHaveURL(at(tidemark));
});

for (const width of [390, 1280]) {
  for (const path of ['/forgot-password', RECOVERY, '/reset-password', '/invitation#token=x', '/account']) {
    test(`${path.split('=')[0]} fits and has no accessibility problems at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await new Backend().signIn(page);
      await saveUser(page);
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => [id, ...nodes.map((node) => node.html)])).toEqual([]);
    });
  }
}
