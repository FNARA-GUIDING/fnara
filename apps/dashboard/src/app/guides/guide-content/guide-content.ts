import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { GuideEditor } from '../guide-editor';
import { GuideSoon } from '../guide-soon/guide-soon';
import { TourEditor } from '../tour-editor/tour-editor';

/** The "Content" tab: the editor of the guide's type, as far as there is one. */
@Component({
  selector: 'app-guide-content',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [GuideSoon, TourEditor],
  templateUrl: './guide-content.html',
  host: { class: 'block min-w-0' },
})
export class GuideContent {
  private readonly editor = inject(GuideEditor);
  protected readonly type = computed(() => this.editor.guide()!.type);
}
