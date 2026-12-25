import type { UpdateSummary } from '@fnara/contracts';
import type { ToPublish } from '../guides/publish-guide/publish-guide';

/** A title can be empty while it is written. */
export const titleOf = (title: string) => title.trim() || 'Untitled update';

/** The parts that a guide has too. Its start date is what the publish date is for an update. */
export const asToPublish = ({ id, title, stage, publishAt, hasUnpublishedChanges }: UpdateSummary): ToPublish => ({
  id,
  name: titleOf(title),
  stage,
  startsAt: publishAt,
  hasUnpublishedChanges,
});
