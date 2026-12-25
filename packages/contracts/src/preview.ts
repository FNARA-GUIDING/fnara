/** What the dashboard gives the SDK's preview file (`fnara-preview.js`) to draw. */
import type { TourFlow } from './flows.js';
import type { Languages, Theme } from './release.js';

export interface PreviewInput {
  /** As it is being edited: it may be unfinished, like a `GuideDraft`. */
  flow: Pick<TourFlow, 'id' | 'type' | 'content'>;
  /** The step to show. A step that the flow does not have shows nothing. */
  stepId: string;
  theme: Theme;
  /** The languages of the project, as in a release. */
  languages: Languages;
  /** Code of the language to show, such as `ar`. */
  language: string;
}
