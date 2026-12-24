import { expect, test } from '@playwright/test';

const user = { id: '00000000-0000-0000-0000-0000000000d1', aud: 'authenticated', email: 'dev@fnara.local', app_metadata: {}, user_metadata: {} };

test('sign in by keyboard', async ({ page }) => {
  await page.route('**/auth/v1/token*', (route) =>
    route.fulfill(
      route.request().postDataJSON().password === 'password123'
        ? { json: { access_token: 'a.e30.c', token_type: 'bearer', expires_in: 3600, refresh_token: 'r', user } }
        : { status: 400, json: { code: 'invalid_credentials', message: 'Invalid login credentials' } },
    ),
  );
  await page.goto('/signin');

  await page.getByRole('button', { name: 'Sign in' }).press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Enter your email and password.');
  await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');

  await page.getByLabel('Email').fill('dev@fnara.local');
  await expect(page.getByLabel('Email')).not.toHaveAttribute('aria-invalid');
  await page.getByLabel('Password').fill('wrong');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Invalid login credentials');

  await page.getByLabel('Password').fill('password123');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/dash');
  await expect(page).toHaveTitle('Overview · Fnara');
});

test('sign up sends the name and asks to confirm the email', async ({ page }) => {
  let sent: { email: string; data: unknown } | undefined;
  await page.route('**/auth/v1/signup*', (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ json: user });
  });
  await page.goto('/signup');

  await page.getByLabel('Name').fill(' Lina Haddad ');
  await page.getByLabel('Work email').fill('lina@tidemark.example');
  await page.getByLabel('Password').fill('short');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Choose a password with at least 8 characters.');
  expect(sent).toBeUndefined();

  await page.getByLabel('Password').fill('long enough');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  expect(sent).toMatchObject({ email: 'lina@tidemark.example', data: { name: 'Lina Haddad' } });
});
