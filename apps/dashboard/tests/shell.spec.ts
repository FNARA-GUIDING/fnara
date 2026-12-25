import { expect, test, type Page } from '@playwright/test';
import { Backend, at, guides, staging, tidemark } from './backend';

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const search = (page: Page) => page.getByRole('combobox', { name: 'Search or jump to' });
const signInByForm = async (page: Page) => {
  await page.getByLabel('Email').fill('lina@tidemark.example');
  await page.getByLabel('Password').fill('password123');
  await page.keyboard.press('Enter');
};

/**
 * The top bar asks for the waiting changes beside the page. Wait for that answer before taking the sign-in or the
 * access away: a late one would act on it by itself, and the link that the test is about to press would be gone.
 */
const changesAnswered = (page: Page) => expect(page.getByRole('link', { name: 'All changes are live' })).toBeVisible();
/** The same for the Overview, which asks more: the setup steps need its numbers, the guides and the people. */
const overviewAnswered = async (page: Page) => {
  await changesAnswered(page);
  await expect(page.getByRole('heading', { name: 'Set up Fnara' })).toBeVisible();
};

test('a new account names its first workspace and is in it, by keyboard', async ({ page }) => {
  const backend = await new Backend().signIn(page);
  backend.workspaces = [];
  await page.goto('/');
  await expect(page).toHaveURL('/welcome');
  await expect(heading(page, 'Create your first workspace')).toBeVisible();

  await page.getByLabel('Name').press('Enter');
  await expect(page.getByText('Give the workspace a name.')).toBeVisible();
  await expect(page.getByLabel('Name')).toBeFocused();
  await page.keyboard.type('Tidemark');
  await page.keyboard.press('Tab');
  await page.keyboard.type('app:acme');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Write the address of your app, like app.acme.com.')).toBeVisible();
  await expect(page.getByLabel('Web address')).toBeFocused();
  expect(backend.calls).not.toContain('POST /v1/projects');

  // The API has the last word on an address.
  await page.getByLabel('Web address').fill('refused.example');
  await page.keyboard.press('Enter');
  await expect.poll(() => backend.calls).toContain('POST /v1/projects');
  await expect(page.getByText('Write the address of your app, like app.acme.com.')).toBeVisible();

  await page.getByLabel('Web address').fill('app.tidemark.example/login');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(at({ id: '00000000-0000-0000-0000-000000000009' }));
  await expect(page.getByRole('button', { name: 'Workspace: Tidemark app.tidemark.example' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Workspace created');
});

test('a problem with creating a workspace is explained, and what was typed stays', async ({ page }) => {
  const backend = await new Backend().signIn(page);
  await page.goto('/welcome');
  await page.getByLabel('Name').fill('Tidemark');
  await page.getByLabel('Web address').fill('app.tidemark.example');
  backend.down = true;
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByText('We could not reach the server.')).toBeVisible();
  await expect(page.getByLabel('Name')).toHaveValue('Tidemark');
  backend.down = false;
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(heading(page, 'Overview')).toBeVisible();
});

test('a shared link opens its workspace and page after signing in', async ({ page }) => {
  const backend = await new Backend().answer(page);
  backend.workspaces = [tidemark, staging];
  await page.goto(at(staging, 'settings'));
  await expect(page).toHaveURL(/\/signin\?returnUrl=/);
  await signInByForm(page);

  await expect(page).toHaveURL(at(staging, 'settings'));
  await expect(page).toHaveTitle('Settings · Fnara');
  await expect(page.getByRole('button', { name: /^Workspace: Tidemark staging/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page');

  // The address without a path goes on where they were.
  await page.goto('/');
  await expect(page).toHaveURL(at(staging));
});

test('a link to a workspace without access says so, and offers a way on', async ({ page }) => {
  const backend = await new Backend().signIn(page);
  await page.goto(at(staging, 'guides'));
  await expect(heading(page, 'You have no access to this workspace')).toBeVisible();
  await expect(page.getByText('You are signed in as lina@tidemark.example.')).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);

  // Another account comes back to the same link.
  await page.getByRole('button', { name: 'Use another account' }).click();
  await expect(page).toHaveURL(/\/signin\?returnUrl=/);
  backend.workspaces = [staging];
  await signInByForm(page);
  await expect(page).toHaveURL(at(staging, 'guides'));
  await expect(heading(page, 'Guides')).toBeVisible();
});

test('somebody who is removed from the workspace while it is open is told', async ({ page }) => {
  const backend = await new Backend().signIn(page);
  await page.goto(at(tidemark));
  await overviewAnswered(page);
  backend.workspaces = [staging];
  await page.getByRole('link', { name: 'Guides' }).click();
  await expect(heading(page, 'You have no access to this workspace')).toBeVisible();
  await page.getByRole('link', { name: 'Your workspaces' }).click();
  await expect(page.getByRole('link', { name: 'Tidemark staging' })).toBeVisible();
});

for (const [way, url] of [['Your workspaces', /\/workspaces$/], ['Use another account', /\/signin\?returnUrl=/]] as const) {
  const press = (page: Page) => page.getByRole(way === 'Your workspaces' ? 'link' : 'button', { name: way }).click();

  test(`a link to a guide without access leads on by “${way}”`, async ({ page }) => {
    await new Backend().signIn(page);
    await page.goto(at(staging, `guides/${guides()[0]!.id}`));
    await expect(heading(page, 'You have no access to this workspace')).toBeVisible();
    await press(page);
    await expect(page).toHaveURL(url);
  });

  test(`somebody removed while a guide is open leaves by “${way}”`, async ({ page }) => {
    const backend = await new Backend().signIn(page);
    backend.guides = guides();
    await page.goto(at(tidemark, `guides/${backend.guides[0]!.id}`));
    await expect(page.getByLabel('Guide name')).toBeVisible();
    backend.workspaces = [staging];
    await page.getByRole('link', { name: 'History' }).click();
    await expect(heading(page, 'You have no access to this workspace')).toBeVisible();
    await press(page);
    await expect(page).toHaveURL(url);
  });
}

test('people with several workspaces get a list, and switch by keyboard', async ({ page }) => {
  const backend = await new Backend().signIn(page);
  backend.workspaces = [tidemark, staging];
  await page.goto('/');
  await expect(page).toHaveURL('/workspaces');
  await expect(page.getByRole('main').getByRole('listitem')).toHaveText([/Tidemark.*app\.tidemark\.example.*8 guides.*Owner/s, /Tidemark staging.*1 guide(?!s).*Editor/s]);
  await page.getByRole('link', { name: 'Tidemark app.tidemark.example' }).press('Enter');
  await expect(page).toHaveURL(at(tidemark));

  backend.waiting = 3;
  const switcher = page.getByRole('button', { name: /^Workspace:/ });
  await switcher.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Tidemark, current' })).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(at(staging));
  await expect(switcher).toContainText('Tidemark staging');
  // Asked again for the other workspace.
  await expect(page.getByRole('link', { name: 'Review 3 changes' })).toHaveAttribute('href', at(staging, 'publish'));
  expect(backend.calls).toContain(`GET /v1/projects/${staging.id}/changes`);
});

test('a new workspace from the switcher, and the focus goes back on Escape', async ({ page }) => {
  await new Backend().signIn(page);
  await page.goto(at(tidemark, 'guides'));
  const switcher = page.getByRole('button', { name: /^Workspace:/ });
  await switcher.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New workspace' });
  await expect(dialog.getByLabel('Name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(switcher).toBeFocused();

  await switcher.click();
  await page.getByRole('menuitem', { name: 'New workspace' }).click();
  await expect(dialog.getByLabel('Name')).toBeFocused();
  await page.keyboard.type('Partner portal');
  await dialog.getByLabel('Web address').fill('partners.tidemark.example');
  await page.keyboard.press('Enter');
  await expect(switcher).toContainText('Partner portal');
  await expect(dialog).toHaveCount(0);
});

test('sign out, and the next person starts at the beginning', async ({ page }) => {
  await new Backend().signIn(page);
  await page.goto(at(tidemark, 'settings'));
  await page.getByRole('button', { name: 'Account: Lina Haddad' }).press('Enter');
  await expect(page.getByRole('menu')).toContainText('Sign out');
  await expect(page.getByText('lina@tidemark.example')).toBeVisible();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/signin');
  await page.goto(at(tidemark));
  await expect(page).toHaveURL(/\/signin/);
});

test('when the sign-in has ended, signing in again leads back', async ({ page }) => {
  const backend = await new Backend().signIn(page);
  await page.goto(at(tidemark));
  await overviewAnswered(page);
  backend.signedOut = true;
  await page.getByRole('link', { name: 'Guides' }).click();
  await expect(page).toHaveURL(/\/signin\?returnUrl=/);
  await expect(page.getByRole('status')).toContainText('You were signed out. Sign in again.');
  backend.signedOut = false;
  await signInByForm(page);
  await expect(page).toHaveURL(at(tidemark, 'guides'));
});

/** Holds back the code of the sign-in page, as a slow network does. Call the answer to let it through. */
const holdSigninPage = async (page: Page): Promise<() => void> => {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/*.js', async (route) => {
    const response = await route.fetch();
    if ((await response.text()).includes('"app-signin"')) await released;
    await route.fulfill({ response });
  });
  return release;
};

for (const [how, leave, ended] of [
  ['signing out', async (page: Page) => {
    await page.getByRole('button', { name: 'Account: Lina Haddad' }).press('Enter');
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
  }, false],
  ['a sign-in that has ended', (page: Page) => page.getByRole('link', { name: 'Guides' }).click(), true],
] as const) {
  test(`${how} does not claim that there is no access while the sign-in page loads`, async ({ page }) => {
    const backend = await new Backend().signIn(page);
    const release = await holdSigninPage(page);
    await page.goto(at(tidemark, 'settings'));
    await expect(heading(page, 'Settings')).toBeVisible();
    await changesAnswered(page);
    backend.signedOut = ended;
    await leave(page);
    await expect(page.getByText('Loading…')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'You have no access to this workspace' })).toHaveCount(0);
    release();
    await expect(heading(page, 'Sign in')).toBeVisible();
  });
}

test('signing out opens the sign-in page without a network', async ({ page, context }) => {
  await new Backend().signIn(page);
  await page.goto(at(tidemark, 'settings'));
  await expect(heading(page, 'Settings')).toBeVisible();
  // The sign-in page is fetched ahead.
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Account: Lina Haddad' }).press('Enter');
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(heading(page, 'Sign in')).toBeVisible();
  await expect(page).toHaveURL('/signin');
});

test('says when the server cannot be reached, and tries again', async ({ page }) => {
  const backend = await new Backend().signIn(page);
  backend.down = true;
  await page.goto(at(tidemark));
  await expect(page.getByText('We could not reach the server. Check your connection and try again.')).toBeVisible();
  backend.down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(heading(page, 'Overview')).toBeVisible();
  await expect(page.getByRole('link', { name: 'All changes are live' })).toBeVisible();

  // Without the number there is still a way to publish.
  backend.down = true;
  await page.getByRole('link', { name: 'Users' }).click();
  await expect(page.getByRole('link', { name: 'Publish', exact: true })).toBeVisible();
});

test('one waiting change is one change', async ({ page }) => {
  const backend = await new Backend().signIn(page);
  backend.waiting = 1;
  await page.goto(at(tidemark));
  await page.getByRole('link', { name: 'Review 1 change', exact: true }).click();
  await expect(page).toHaveURL(at(tidemark, 'publish'));
});

test('on a phone the sidebar is a drawer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await new Backend().signIn(page);
  await page.goto(at(tidemark));
  const open = page.getByRole('button', { name: 'Open navigation' });
  const sidebar = page.getByRole('complementary', { name: 'Sidebar' });
  await expect(open).toBeVisible();
  await expect(sidebar).toBeHidden();

  await open.press('Enter');
  await expect(sidebar.getByRole('button', { name: /^Workspace:/ })).toBeFocused();
  // The page behind it is out of reach.
  await expect(page.locator('[inert]').getByRole('button', { name: 'Open navigation' })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(sidebar).toBeHidden();
  await expect(open).toBeFocused();

  await open.click();
  await expect(sidebar).toBeVisible();
  await page.mouse.click(380, 400);
  await expect(sidebar).toBeHidden();

  await open.click();
  await expect(sidebar).toBeVisible();
  // Escape in a menu closes the menu only.
  await sidebar.getByRole('button', { name: /^Workspace:/ }).press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(sidebar).toBeVisible();

  await sidebar.getByRole('link', { name: 'Knowledge base' }).click();
  await expect(sidebar).toBeHidden();
  await expect(heading(page, 'Knowledge base')).toBeFocused();

  await open.click();
  await expect(sidebar).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.getByRole('button', { name: 'Search or jump to' })).toBeVisible();
});

test('Ctrl K jumps to pages, guides, articles and people', async ({ page }) => {
  const backend = await new Backend().signIn(page);
  await page.goto(at(tidemark));
  await expect(heading(page, 'Overview')).toBeVisible();
  const options = page.getByRole('option');
  const chosen = page.getByRole('option', { selected: true });

  await page.keyboard.press('Control+k');
  await expect(search(page)).toBeFocused();
  await expect(options).toHaveText(['Overview', 'Guides', 'Knowledge base', 'Product updates', 'Users', 'Install', 'Settings', 'Publish', 'Docs']);
  await page.keyboard.press('ArrowUp');
  await expect(chosen).toHaveText('Docs');
  await expect(search(page)).toHaveAttribute('aria-activedescendant', (await chosen.getAttribute('id'))!);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(at(tidemark, 'docs'));
  await expect(search(page)).toHaveCount(0);

  backend.found = {
    guides: [{ id: 'g1', name: 'Set your prices', type: 'tour' }],
    articles: [{ id: 'a1', title: 'How to set up seats' }],
    people: [{ id: 'p1', name: 'Seth Vega', email: 'seth@example.com' }],
  };
  await page.keyboard.press('Control+k');
  await expect(search(page)).toBeFocused();
  await page.keyboard.type('set');
  await expect(options).toHaveText(['Settings', /Set your prices\s*Product tour/, 'How to set up seats', /Seth Vega\s*seth@example\.com/]);
  expect(backend.calls).toContain('search set');
  // Not once for every letter.
  expect(backend.calls).not.toContain('search se');
  for (const [presses, address] of [[1, 'guides/g1'], [2, 'knowledge/a1'], [3, 'users/p1']] as const) {
    if (!(await search(page).count())) {
      await page.keyboard.press('Control+k');
      await expect(search(page)).toBeFocused();
      await page.keyboard.type('set');
      await expect(options).toHaveCount(4);
    }
    for (let i = 0; i < presses; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(at(tidemark, address));
  }
});

test('the search box says when it finds nothing or cannot ask, and gives the focus back', async ({ page }) => {
  const backend = await new Backend().signIn(page);
  await page.goto(at(tidemark));
  const button = page.getByRole('button', { name: 'Search or jump to' });
  await button.press('Enter');
  await expect(search(page)).toBeFocused();
  await page.keyboard.type('zebra');
  await expect(page.getByText('Nothing matches “zebra”.')).toBeVisible();
  backend.down = true;
  await page.keyboard.type('s');
  await expect(page.getByRole('alert')).toContainText('We could not reach the server.');
  // The same text again, typed faster than the pause, asks again.
  backend.down = false;
  await page.keyboard.press('Backspace');
  await page.keyboard.type('s');
  await expect(page.getByText('Nothing matches “zebras”.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  backend.down = true;
  await page.keyboard.type('x');
  await expect(page.getByRole('alert')).toContainText('We could not reach the server.');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(at(tidemark));
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
});
