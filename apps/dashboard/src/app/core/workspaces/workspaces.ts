import { Injectable, inject, resource } from '@angular/core';
import { Router } from '@angular/router';
import type { NewWorkspace, Workspace, WorkspaceSummary } from '@fnara/contracts';
import { Api } from '../api/api';
import { AuthService } from '../auth/auth.service';

const LAST_OPENED = 'fnara.workspace';

/** The workspaces of the person who is signed in. */
@Injectable({ providedIn: 'root' })
export class Workspaces {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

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

  async rename(id: string, name: string): Promise<void> {
    const renamed = await this.api.patch<Workspace>(`/v1/projects/${id}`, { name });
    if (this.mine.hasValue()) this.mine.update((all) => all?.map((workspace) => (workspace.id === id ? { ...workspace, name: renamed.name } : workspace)));
  }

  /** After leaving or deleting this one: opens what is left. */
  async moveOn(id: string): Promise<void> {
    const rest = (this.mine.hasValue() ? (this.mine.value() ?? []) : []).filter((workspace) => workspace.id !== id);
    // First the page, or it would say for a moment that there is no access.
    await this.router.navigateByUrl(this.startPage(rest));
    this.mine.set(rest);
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
