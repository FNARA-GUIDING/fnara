import type { Database, Queryable } from '../database.js';
import { StudioLimits } from './studio-limits.js';
import { StudioLinks } from './studio-links.service.js';

/** A guide with a trigger on an element, a member who may change it, and one allowed website. */
const query = async (text: string) => {
  if (text.includes('from content_items')) return [{ type: 'tour', stage: 'draft', draft: { targeting: { trigger: { type: 'click' } } } }];
  if (text.includes('from allowed_origins')) return [{ origin: 'https://app.example.com' }];
  return text.includes('from memberships') ? [{}] : [];
};
const database = { transaction: (work: (tx: Queryable) => unknown) => work({ query } as Queryable) } as unknown as Database;

it('refuses a link when the account had too many', async () => {
  const links = new StudioLinks(database, new StudioLimits({ links: 1, failedStarts: 1 }));
  const create = (accountId: string) => links.create('project', accountId, 'guide', { pageUrl: 'https://app.example.com', slot: { kind: 'trigger' } });
  await expect(create('kim')).resolves.toHaveProperty('url');
  await expect(create('kim')).rejects.toMatchObject({ status: 429 });
  await expect(create('sam')).resolves.toHaveProperty('url');
});
