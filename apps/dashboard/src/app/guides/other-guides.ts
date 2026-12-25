import { Injectable, computed, inject, resource } from '@angular/core';
import type { GuideListItem } from '@fnara/contracts';
import { Api } from '../core/api/api';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { GuideEditor } from './guide-editor';

/** The other guides, for what links to one. Provided by the editor that needs them, which loads them. */
@Injectable()
export class OtherGuides {
  private readonly api = inject(Api);
  private readonly current = inject(CurrentWorkspace);
  private readonly editor = inject(GuideEditor);
  private readonly loaded = resource({
    loader: ({ abortSignal }) => this.api.get<GuideListItem[]>(this.current.apiPath('/guides'), { signal: abortSignal }),
  });

  /** With the archived ones, which an old link can lead to. Empty until there is an answer. */
  readonly all = computed(() => (this.loaded.hasValue() ? this.loaded.value().filter(({ id }) => id !== this.editor.guide()?.id) : []));
  /** Those that can be chosen. */
  readonly list = computed(() => this.all().filter(({ stage }) => stage !== 'archived'));
  readonly state = computed(() => (this.loaded.isLoading() ? 'loading' : this.loaded.error() ? 'failed' : 'ready'));

  retry(): void {
    this.loaded.reload();
  }
}
