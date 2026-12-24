import { loadEnv } from '../env.js';
import { captureLogs, startApp } from '../testing/test-app.js';
import { Mailer } from './mailer.js';

const EMAIL = { to: 'new@example.com', subject: 'Hello', text: 'https://app.example.com/invitation#token=secret-token' };

async function send(API_EMAIL?: string) {
  const logs = captureLogs();
  const { app } = await startApp(loadEnv({ API_DATABASE_URL: 'postgres://fnara_api@127.0.0.1:1/x', SUPABASE_URL: 'http://auth.test', API_EMAIL }));
  try {
    const failure = await app.get(Mailer).send(EMAIL).then(() => undefined, (error: Error) => error.message);
    return { failure, log: logs.text() };
  } finally {
    await app.close();
    logs.stop();
  }
}

it('writes the email to the log when asked to', async () => {
  const { failure, log } = await send('log');
  expect(failure).toBeUndefined();
  for (const part of Object.values(EMAIL)) expect(log).toContain(part);
});

it('otherwise fails, and keeps the link out of the log', async () => {
  const { failure, log } = await send();
  expect(failure).toBe('No email provider is set up');
  expect(log).not.toContain('secret-token');
});
