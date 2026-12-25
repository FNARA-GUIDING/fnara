import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import type { Block, ElementTarget } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { StatusBadge } from '../ui/badge/status-badge';
import { BlockEditor } from '../ui/block-editor/block-editor';
import { Callout } from '../ui/callout/callout';
import { Confirm } from '../ui/confirm/confirm';
import { EditorFrame } from '../ui/editor-frame/editor-frame';
import { ElementField } from '../ui/element-field/element-field';
import { EmptyState } from '../ui/empty-state/empty-state';
import { Icon } from '../ui/icon/icon';
import type { IconName } from '../ui/icon/icons';
import { ListRow } from '../ui/list-row/list-row';
import { PageHeader } from '../ui/page-header/page-header';
import { Panel } from '../ui/panel/panel';
import { Stats, type Stat } from '../ui/stats/stats';
import { Toasts } from '../ui/toasts/toasts';

interface SampleGuide {
  heading: string;
  text: string;
  icon: IconName;
  status: 'published' | 'scheduled' | 'draft' | 'paused' | 'archived';
  changed?: boolean;
}

/** Every shared component on one page. Only in development. */
@Component({
  selector: 'app-samples',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BlockEditor, ButtonModule, Callout, EditorFrame, ElementField, EmptyState, Icon, ListRow, PageHeader, Panel, Stats, StatusBadge],
  templateUrl: './samples.html',
})
export class Samples {
  private readonly confirm = inject(Confirm);
  private readonly toasts = inject(Toasts);

  protected readonly stats: Stat[] = [
    { label: 'Active users', value: '5,480', note: '8% more than before', trend: 'up' },
    { label: 'Saw a guide', value: '4,848', note: '5% more than before', trend: 'up' },
    { label: 'Completed one', value: '48%', note: '2 points less than before', trend: 'down' },
    { label: 'Live guides', value: '5', note: '2 with changes to publish' },
  ];

  protected readonly guides: SampleGuide[] = [
    { heading: 'Welcome to Tidemark', text: 'Product tour, First week', icon: 'guides', status: 'published', changed: true },
    { heading: 'Summer season pricing', text: 'Announcement, Features', icon: 'megaphone', status: 'scheduled' },
    { heading: 'Calendar tips', text: 'Hotspots, Features', icon: 'hotspot', status: 'draft' },
    { heading: 'Quarterly NPS', text: 'Survey, Feedback', icon: 'survey', status: 'paused' },
    { heading: 'Get started', text: 'Checklist, First week', icon: 'checklist', status: 'archived' },
  ];

  protected readonly parts = ['Welcome', 'Create a trip', 'All set'];
  protected readonly part = signal<number | null>(null);

  protected readonly blocks = signal<Block[]>([
    { type: 'heading', id: 'title', text: 'Create a trip' },
    { type: 'text', id: 'body', text: 'A trip is one departure. Pick a time and a boat.' },
    { type: 'button', id: 'next', label: 'Next', style: 'primary', action: { type: 'next' } },
  ]);

  protected readonly newTrip: ElementTarget = { selectors: [{ kind: 'role', value: 'button', name: 'New trip' }], grade: 'stable' };
  protected readonly fragile: ElementTarget = { selectors: [{ kind: 'css', value: 'main > div:nth-child(2) > div:nth-child(1)' }], grade: 'fragile' };
  protected readonly target = signal<ElementTarget | null>(null);

  protected readonly choosePicture = async () => ({ assetId: 'sample', url: '/favicon.ico', alt: 'The Fnara mark' });

  protected archive(): void {
    this.toasts.show('Guide archived', () => this.toasts.show('Guide restored'));
  }

  protected async deleteWorkspace(): Promise<void> {
    const yes = await this.confirm.ask({
      title: 'Delete this workspace?',
      text: 'Its guides, people and numbers are deleted for good.',
      action: 'Delete workspace',
      danger: true,
      typeToConfirm: 'Tidemark',
    });
    if (yes) this.toasts.show('Workspace deleted');
  }
}
