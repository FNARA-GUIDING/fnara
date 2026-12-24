import AxeBuilder from '@axe-core/playwright';
import fixture from '@fnara/contracts/fixtures/release.json' with { type: 'json' };
import type { Release, SurveyFlow, SurveyQuestion } from '@fnara/contracts';
import { expect, test, type Page } from '@playwright/test';

const release = fixture as Release;
const survey = release.flows.find((flow): flow is SurveyFlow => flow.type === 'survey')!;
const { questions } = survey.content;

const card = (page: Page) => page.locator('#fnara-overlay-root').getByRole('dialog');
const next = (page: Page) => card(page).getByRole('button', { name: /^(Next|Send)$/ }).click();
const count = (page: Page, n: number, total = questions.length) => expect(card(page).getByRole('img', { name: `Question ${n} of ${total}` })).toBeVisible();

/** Opens a page where only this survey starts, by itself. */
async function open(page: Page, asked: SurveyQuestion[] = questions, path = '/projects') {
  const targeting = { ...survey.targeting, trigger: { type: 'page_load' }, delaySeconds: 0, people: { match: 'all', rules: [] } };
  const flow = { ...survey, targeting, content: { ...survey.content, questions: asked } };
  await page.route('**/release.json*', (route) => route.fulfill({ json: { ...release, flows: [flow] }, headers: { 'access-control-allow-origin': '*' } }));
  await page.goto(path);
  await expect(card(page)).toBeVisible();
}

test('the example survey comes after its event, and can be done with the mouse', async ({ page }) => {
  const flows = [survey];
  await page.route('**/release.json*', (route) => route.fulfill({ json: { ...release, flows }, headers: { 'access-control-allow-origin': '*' } }));
  await page.goto('/projects');
  await page.getByRole('button', { name: 'Finish a project' }).click();
  await expect(card(page)).toHaveAccessibleName('How likely are you to recommend us?', { timeout: 8000 });
  await card(page).getByText('9', { exact: true }).click();
  await expect(card(page).getByRole('radio', { name: '9' })).toBeChecked();
  await next(page);
  await card(page).getByText('5', { exact: true }).click();
  await next(page);
  await card(page).getByText('Reading results').click();
  await next(page);
  await card(page).getByText('More themes').click();
  await card(page).getByText('More reports').click();
  await expect(card(page).getByRole('checkbox', { checked: true })).toHaveCount(2);
  await next(page);
  await card(page).getByRole('textbox', { name: 'Anything else?' }).fill('No');
  await next(page);
  await expect(card(page)).toContainText('Thank you!');
  await card(page).getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('#fnara-overlay-root')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test('works with the keyboard alone, and says what each control is', async ({ page }) => {
  await open(page);
  await expect(card(page)).toBeFocused();
  const scale = card(page).getByRole('group', { name: 'How likely are you to recommend us?' });
  await expect(scale.getByRole('radio')).toHaveCount(11);
  await page.keyboard.press('Tab');
  await expect(scale.getByRole('radio', { name: '0, Not likely' })).toBeFocused();
  // Nothing is chosen yet, and it is required.
  await page.keyboard.press('Enter');
  await expect(card(page).getByRole('alert')).toHaveText('Please answer this question.');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(scale.getByRole('radio', { name: '2', exact: true })).toBeChecked();
  await expect(card(page).getByRole('alert')).toBeEmpty();
  await page.keyboard.press('Enter');

  await expect(card(page)).toBeFocused();
  await expect(card(page)).toHaveAccessibleName('How easy is User Guider to use?');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowDown');
  await expect(card(page).getByRole('radio', { name: 'Reading results' })).toBeChecked();
  await page.keyboard.press('Enter');
  const many = card(page).getByRole('group', { name: 'What should we add next?' });
  await expect(many).toHaveAccessibleDescription('Pick all that fit.');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(many.getByRole('checkbox', { checked: true })).toHaveCount(2);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Line one');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Line two');
  await expect(card(page).getByRole('textbox')).toHaveValue('Line one\nLine two');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(card(page)).toContainText('Thank you!');
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
});

test('a reload in the middle goes on at the same question, also on another page', async ({ page }) => {
  await open(page);
  await card(page).getByText('7', { exact: true }).click();
  await next(page);
  await count(page, 2);
  await page.reload();
  await expect(card(page)).toHaveAccessibleName('How easy is User Guider to use?');
  await page.goto('/calendar');
  await count(page, 2);
  await page.getByRole('link', { name: 'Team' }).click();
  await count(page, 2);
  await card(page).getByRole('button', { name: 'Close' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test('the page stays usable, and its shortcuts do not hear what is typed in the survey', async ({ page }) => {
  await open(page, [questions[4]!]);
  await page.evaluate(() => {
    (window as unknown as { keys: string[] }).keys = [];
    addEventListener('keydown', (event) => (window as unknown as { keys: string[] }).keys.push(event.key));
  });
  await card(page).getByRole('textbox').pressSequentially('abc');
  expect(await page.evaluate(() => (window as unknown as { keys: string[] }).keys)).toEqual([]);
  await page.getByTestId('new-project').click();
  await page.locator('#project-form input').fill('Works');
  await expect(card(page)).toBeVisible();
});

test('is in the corner where a line ends', async ({ page }) => {
  await open(page);
  const { width, height } = page.viewportSize()!;
  const box = (await card(page).boundingBox())!;
  expect([width - box.x - box.width, height - box.y - box.height].map(Math.round)).toEqual([16, 16]);
  await card(page).getByRole('button', { name: 'Close' }).click();
  await page.goto('/ar');
  await page.evaluate((id) => (window as unknown as { Fnara: { start(id: string): void } }).Fnara.start(id), survey.id);
  await expect(card(page)).toBeVisible();
  expect(Math.round((await card(page).boundingBox())!.x)).toBe(16);
});

test('fits a narrow phone, with targets that are large enough', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 500 });
  await open(page);
  await expect(card(page)).toBeInViewport({ ratio: 1 });
  for (const radio of await card(page).getByRole('radio').all()) {
    const box = (await radio.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
  }
});

test('a survey and a tour do not start over each other, and an asked tour takes its place', async ({ page }) => {
  const tour = release.flows.find((flow) => flow.id === 'welcome-tour')!;
  const mine = { ...survey, targeting: { ...survey.targeting, trigger: { type: 'page_load' }, delaySeconds: 0 } };
  await page.route('**/release.json*', (route) => route.fulfill({ json: { ...release, frequency: {}, flows: [tour, mine] }, headers: { 'access-control-allow-origin': '*' } }));
  await page.goto('/home');
  await expect(card(page)).toHaveAccessibleName('How likely are you to recommend us?');
  // The tour would come after two seconds.
  await page.waitForTimeout(2500);
  await expect(card(page)).toHaveCount(1);
  await page.evaluate(() => (window as unknown as { Fnara: { start(id: string): void } }).Fnara.start('welcome-tour'));
  // The survey looks a few times a second whether something else took its place, so for a moment both are there.
  await expect(card(page).and(page.getByRole('dialog', { name: 'How likely are you to recommend us?' }))).toHaveCount(0);
  await expect(card(page)).toHaveAccessibleName('Welcome to User Guider');
  await page.reload();
  await expect(card(page)).toHaveAccessibleName('Welcome to User Guider');
});

for (const [n, question] of questions.entries()) {
  for (const path of ['/projects', '/ar', '/strict']) {
    test(`axe finds nothing and no policy breaks: ${question.type} on ${path}`, async ({ page }) => {
      const problems: string[] = [];
      page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
      page.on('pageerror', (error) => problems.push(error.message));
      await open(page, [question, questions[(n + 1) % questions.length]!], path);
      if (question.type !== 'text') await card(page).locator('input').nth(1).check();
      await expect(card(page)).toHaveCSS('opacity', '1');
      const { violations } = await new AxeBuilder({ page }).include('#fnara-overlay-root').analyze();
      expect(violations.map((found) => [found.id, ...found.nodes.map((node) => node.html)])).toEqual([]);
      expect(problems).toEqual([]);
    });
  }
}
