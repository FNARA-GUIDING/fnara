import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { Api } from '../core/api/api';
import { AuthService } from '../core/auth/auth.service';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { PublishPage } from './publish-page';

const changed = { id: 'g', name: 'Tour', type: 'tour', stage: 'published', hasUnpublishedChanges: true, savedAt: 'then', savedBy: null };

describe('PublishPage', () => {
  it('gives the changes, the check and the look before a discard a time limit', async () => {
    const answers: Record<string, unknown> = {
      '/p/guides': [changed],
      '/p/articles': [],
      '/p/updates': [],
      '/p/releases': { pointerUrl: '', releases: [] },
      '/p/guides/g/changes': { changes: [] },
      '/p/guides/g': { revision: 1, savedAt: 'then', savedBy: null },
    };
    const get = vi.fn(async (path: string) => answers[path]);
    const post = vi.fn(async () => ({ items: [], release: null }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: Api, useValue: { get, post } },
        { provide: AuthService, useValue: { account: () => ({ id: 'me' }) } },
        {
          provide: CurrentWorkspace,
          useValue: { apiPath: (path: string) => `/p${path}`, url: (page: string) => `/w/${page}`, waiting: { reload: () => true, isLoading: () => false } },
        },
      ],
    });
    const page = TestBed.createComponent(PublishPage);
    page.autoDetectChanges();
    const limit = { timeout: 15_000 };
    await vi.waitFor(() => expect(post).toHaveBeenCalledWith('/p/publish/check', { itemIds: ['g'] }, limit));
    expect(get).toHaveBeenCalledWith('/p/guides/g/changes', { signal: expect.any(AbortSignal) as AbortSignal, ...limit });

    (page.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[aria-label="Discard changes to Tour"]')!.click();
    await vi.waitFor(() => expect(get).toHaveBeenCalledWith('/p/guides/g', limit));
  });
});
