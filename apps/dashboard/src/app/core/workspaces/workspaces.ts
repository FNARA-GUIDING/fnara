import { Injectable, inject, resource } from '@angular/core';
import type { NewWorkspace, Workspace, WorkspaceSummary } from '@fnara/contracts';
import { Api } from '../api/api';
import { AuthService } from '../auth/auth.service';

const LAST_OPENED = 'fnara.workspace';

/** The workspaces of the person who is signed in. */
@Injectable({ providedIn: 'root' })
export class Workspaces {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthService);

  /** Loaded again for another person. */
  readonly mine = resource({
    params: () => this.auth.account()?.id,
    loader: ({ abortSignal }) => this.api.get<WorkspaceSummary[]>('/v1/projects', { signal: abortSignal }),
  });

  async create(workspace: NewWorkspace): Promise<Workspace> {
    const created = await this.api.post<Workspace>('/v1/projects', workspace);
    // Known at once, so that it opens without waiting for the list.
    if (this.mine.hasValue()) {
      this.mine.update((all) => [...(all ?? []), { ...created, website: workspace.website, guides: 0 }].sort((a, b) => a.name.localeCompare(b.name)));
    }
    return created;
  }

  remember(id: string): void {
    localStorage.setItem(LAST_OPENED, id);
  }

  /** Where somebody with these workspaces starts. */
  startPage(all: WorkspaceSummary[]): string {
    if (all.length === 0) return '/welcome';
    const last = localStorage.getItem(LAST_OPENED);
    const start = all.find(({ id }) => id === last) ?? (all.length === 1 ? all[0] : undefined);
    return start ? workspaceUrl(start.id) : '/workspaces';
  }
}

/** The address of a page in a workspace. */
export const workspaceUrl = (id: string, page = 'overview') => `/w/${id}/${page}`;

/** `app.example.com` for `https://app.example.com`. */
export const websiteName = (origin: string | null) => origin?.replace(/^https?:\/\//, '') ?? 'No website yet';
