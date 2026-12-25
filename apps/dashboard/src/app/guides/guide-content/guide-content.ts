import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AnnouncementEditor } from '../announcement-editor/announcement-editor';
import { ChecklistEditor } from '../checklist-editor/checklist-editor';
import { GuideEditor } from '../guide-editor';
import { GuideSoon } from '../guide-soon/guide-soon';
import { HotspotEditor } from '../hotspot-editor/hotspot-editor';
import { SurveyEditor } from '../survey-editor/survey-editor';
import { TourEditor } from '../tour-editor/tour-editor';

/** The "Content" tab: the editor of the guide's type, as far as there is one. */
@Component({
  selector: 'app-guide-content',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AnnouncementEditor, ChecklistEditor, GuideSoon, HotspotEditor, SurveyEditor, TourEditor],
  templateUrl: './guide-content.html',
  host: { class: 'block min-w-0' },
})
export class GuideContent {
  private readonly editor = inject(GuideEditor);
  protected readonly type = computed(() => this.editor.guide()!.type);
}
