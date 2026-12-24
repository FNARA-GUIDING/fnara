import { ChangeDetectionStrategy, Component, computed, inject, resource } from '@angular/core';
import type { GuideChanges, GuideHistoryEntry } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { Api } from '../../core/api/api';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Badge } from '../../ui/badge/badge';
import { Icon } from '../../ui/icon/icon';
import { LoadState } from '../../ui/load-state/load-state';
import { Panel } from '../../ui/panel/panel';
import { Toasts } from '../../ui/toasts/toasts';
import { ago } from '../ago';
import { GuideActions } from '../guide-actions';
import { GuideEditor } from '../guide-editor';

/** Who published what and when. */
@Component({
  selector: 'app-guide-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Badge, ButtonModule, Icon, LoadState, Panel],
  templateUrl: './guide-history.html',
  host: { class: 'block' },
})
export class GuideHistory {
  private readonly api = inject(Api);
  private readonly toasts = inject(Toasts);
  private readonly current = inject(CurrentWorkspace);
  private readonly actions = inject(GuideActions);
  protected readonly editor = inject(GuideEditor);

  protected readonly guide = computed(() => this.editor.guide()!);
  protected readonly ago = ago;
  /** A draft that people do not see. */
  protected readonly waiting = computed(() => this.guide().stage === 'draft' || this.guide().hasUnpublishedChanges);

  protected readonly history = resource({
    // Again after a save, a publish and the like.
    params: () => `${this.guide().savedAt} ${this.guide().stage} ${this.guide().hasUnpublishedChanges}`,
    loader: async ({ abortSignal }) => {
      const path = this.current.apiPath(`/guides/${this.guide().id}`);
      const [versions, { changes }] = await Promise.all([
        this.api.get<GuideHistoryEntry[]>(`${path}/versions`, { signal: abortSignal }),
        this.api.get<GuideChanges>(`${path}/changes`, { signal: abortSignal }),
      ]);
      return { versions, changes };
    },
  });

  protected publish(): void {
    this.actions.dialog.set({ kind: 'publish', guide: this.guide() });
  }

  protected async restore(version: number): Promise<void> {
    const before = await this.editor.restore(version);
    if (before) this.toasts.show(`Version ${version} is now your draft`, () => this.editor.change(() => before));
  }
}
