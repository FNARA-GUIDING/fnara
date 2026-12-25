import { Injectable, computed, inject, resource } from '@angular/core';
import type { GuideListItem } from '@fnara/contracts';
import { Api } from '../core/api/api';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { GuideEditor } from './guide-editor';

/** The guides that a button of this one can start. Provided by the editor that needs them, which loads them. */
@Injectable()
export class OtherGuides {
  private readonly api = inject(Api);
  private readonly current = inject(CurrentWorkspace);
  private readonly editor = inject(GuideEditor);
  private readonly all = resource({
    loader: ({ abortSignal }) => this.api.get<GuideListItem[]>(this.current.apiPath('/guides'), { signal: abortSignal }),
  });

  /** Empty until there is an answer. */
  readonly list = computed(() => (this.all.hasValue() ? this.all.value().filter(({ id, stage }) => id !== this.editor.guide()?.id && stage !== 'archived') : []));
  readonly state = computed(() => (this.all.isLoading() ? 'loading' : this.all.error() ? 'failed' : 'ready'));

  retry(): void {
    this.all.reload();
  }
}
