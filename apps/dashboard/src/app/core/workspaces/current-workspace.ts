import { Injectable, computed, effect, inject, resource } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import type { WaitingChanges } from '@fnara/contracts';
import { Api } from '../api/api';
import { ApiFailure } from '../api/api-failure';
import { Workspaces, workspaceUrl } from './workspaces';

/** The workspace in the address. Every page under `/w/:workspaceId` can inject it. Another workspace means another shell, with new pages. */
@Injectable()
export class CurrentWorkspace {
  private readonly api = inject(Api);
  private readonly workspaces = inject(Workspaces);

  readonly id = inject(ActivatedRoute).snapshot.paramMap.get('workspaceId')!;
  /** Undefined while loading, and for somebody who has no access. */
  readonly workspace = computed(() => {
    const { mine } = this.workspaces;
    return mine.hasValue() ? mine.value()?.find(({ id }) => id === this.id) : undefined;
  });

  /** Owners also manage members, keys and deletion. The API refuses it to editors, so this only decides what to show. */
  readonly isOwner = computed(() => this.workspace()?.role === 'owner');

  /** How many changes wait to be published. Call `waiting.reload()` after a change that people do not see yet. */
  readonly waiting = resource({
    params: () => (this.workspace() ? this.id : undefined),
    loader: ({ abortSignal }) => this.api.get<WaitingChanges>(this.apiPath('/changes'), { signal: abortSignal }),
  });

  constructor() {
    // The list can be older than the invitation that made the link work.
    if (this.workspaces.mine.hasValue() && !this.workspace()) this.workspaces.mine.reload();
    // No longer a member, or the workspace was deleted.
    effect(() => {
      const error = this.waiting.error();
      if (error instanceof ApiFailure && error.code === 'not_found') this.workspaces.mine.reload();
    });
  }

  /** `apiPath('/guides')` is the address of its guides in the API. */
  apiPath(path: string): string {
    return `/v1/projects/${this.id}${path}`;
  }

  /** `url('guides')` is the address of its guides in the dashboard. */
  url(page: string): string {
    return workspaceUrl(this.id, page);
  }
}
