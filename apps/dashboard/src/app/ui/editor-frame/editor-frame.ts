import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * The frame of a guide editor. `frameList` is the list at the start, such as the steps of a tour. What has no slot
 * goes in the middle. `frameSide` is at the end and takes no room while it is empty. They stack on a narrow screen.
 */
@Component({
  selector: 'app-editor-frame',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './editor-frame.html',
  host: { class: '@container block min-w-0' },
})
export class EditorFrame {}
