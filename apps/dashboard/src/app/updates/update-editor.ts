import { Injectable } from '@angular/core';
import type { Update } from '@fnara/contracts';
import { DraftEditor } from '../guides/guide-editor';

/** The update of one update page. */
@Injectable()
export class UpdateEditor extends DraftEditor<Update> {
  protected readonly kind = 'update';
  readonly update = this.item;
}
