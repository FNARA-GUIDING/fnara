import { describe, expect, it, vi } from 'vitest';
import type { Api } from '../core/api/api';
import type { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { loadItems } from './publish-items';

describe('loadItems', () => {
  it('gives each list a time limit', async () => {
    const get = vi.fn(async () => []);
    await loadItems({ get } as unknown as Api, { apiPath: (path: string) => path } as CurrentWorkspace);
    expect(get.mock.calls).toEqual(['/guides', '/articles', '/updates'].map((path) => [path, { signal: undefined, timeout: 15_000 }]));
  });
});
