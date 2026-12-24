import { Injectable, inject, resource, signal } from '@angular/core';
import type { ChangeReleaseSettings, ReleaseSettings } from '@fnara/contracts';
import { Api } from '../core/api/api';
import { failureMessage } from '../core/api/api-failure';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { Toasts } from '../ui/toasts/toasts';

export type Languages = ReleaseSettings['languages'];

/** Theme, limits and languages. They have no draft: saving makes a new release file. Each page has its own. */
@Injectable()
export class ReleaseSettingsStore {
  private readonly api = inject(Api);
  private readonly toasts = inject(Toasts);
  private readonly path = inject(CurrentWorkspace).apiPath('/release-settings');

  readonly settings = resource({ loader: ({ abortSignal }) => this.api.get<ReleaseSettings>(this.path, { signal: abortSignal }) });
  readonly saving = signal(false);
  readonly problem = signal<string | null>(null);

  /** False when it was not saved. Then `problem` says why. */
  save(change: ChangeReleaseSettings, done: string): Promise<boolean> {
    return this.send(() => Promise.resolve(change), done);
  }

  /**
   * The API takes the whole list, and deletes the translations of a language that is not in it. So `change` gets the list as it
   * is now, with what a teammate added since this page was opened. Null when it no longer applies: then nothing is saved.
   */
  saveLanguages(change: (now: Languages) => Languages | null, done: string): Promise<boolean> {
    return this.send(async () => {
      const latest = await this.api.get<ReleaseSettings>(this.path);
      this.settings.set(latest);
      const languages = change(latest.languages);
      return languages && { languages };
    }, done);
  }

  private async send(prepare: () => Promise<ChangeReleaseSettings | null>, done: string): Promise<boolean> {
    if (this.saving()) return false;
    this.problem.set(null);
    this.saving.set(true);
    try {
      const change = await prepare();
      if (!change) return false;
      this.settings.set(await this.api.patch<ReleaseSettings>(this.path, change));
      this.toasts.show(`${done}. Your sites have it within a minute.`);
      return true;
    } catch (error) {
      this.problem.set(failureMessage(error));
      return false;
    } finally {
      this.saving.set(false);
    }
  }
}
