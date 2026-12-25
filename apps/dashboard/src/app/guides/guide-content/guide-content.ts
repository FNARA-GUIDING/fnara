import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AnnouncementEditor } from '../announcement-editor/announcement-editor';
import { ChecklistEditor } from '../checklist-editor/checklist-editor';
import { GuideEditor } from '../guide-editor';
import { HotspotEditor } from '../hotspot-editor/hotspot-editor';
import { ResourceCenterEditor } from '../resource-center-editor/resource-center-editor';
import { SurveyEditor } from '../survey-editor/survey-editor';
import { TourEditor } from '../tour-editor/tour-editor';

/** The "Content" tab: the editor of the guide's type. */
@Component({
  selector: 'app-guide-content',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AnnouncementEditor, ChecklistEditor, HotspotEditor, ResourceCenterEditor, SurveyEditor, TourEditor],
  templateUrl: './guide-content.html',
  host: { class: 'block min-w-0' },
})
export class GuideContent {
  private readonly editor = inject(GuideEditor);
  protected readonly type = computed(() => this.editor.guide()!.type);
}
