import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import type { ArticleFeedbackRequest, EventPerson, UpdateReactionRequest } from '@fnara/contracts';
import { articleFeedbackRequestSchema, updateReactionRequestSchema } from '@fnara/contracts/schemas';
import { Public } from '../access/access.js';
import { Database, type Queryable } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { ProjectKeys } from '../keys/project-keys.js';
import { keepProject } from '../releases/release-requests.js';
import { SdkProjectId } from '../sdk/sdk-access.js';
import { saveReaction } from '../updates/reactions.js';
import { People } from './people.js';
import { checkSignature } from './signature.js';

/** What people on the customer's site think of an article or an update. One answer for each, and the last one counts. */
@Public()
@Controller('sdk')
export class FeedbackController {
  constructor(
    private readonly db: Database,
    private readonly keys: ProjectKeys,
    private readonly people: People,
  ) {}

  @Post('article-feedback')
  @HttpCode(204)
  article(@SdkProjectId() projectId: string, @Body({ schema: articleFeedbackRequestSchema }) { person, articleId, helpful }: ArticleFeedbackRequest): Promise<void> {
    return this.save(projectId, person, async (tx, personId) => {
      const saved = await tx.query(
        `insert into article_feedback (project_id, article_id, end_user_id, helpful)
         select $1, a.id, $3, $4 from articles a join content_items i on i.project_id = a.project_id and i.id = a.id
         where a.project_id = $1 and a.id = $2 and i.stage = 'published' for key share of a
         on conflict (article_id, end_user_id) do update set helpful = excluded.helpful returning article_id`,
        [projectId, articleId, personId, helpful],
      );
      return saved.length > 0;
    });
  }

  @Post('update-reaction')
  @HttpCode(204)
  update(@SdkProjectId() projectId: string, @Body({ schema: updateReactionRequestSchema }) { person, updateId, reaction }: UpdateReactionRequest): Promise<void> {
    return this.save(projectId, person, (tx, personId) => saveReaction(tx, projectId, updateId, { end_user_id: personId }, reaction));
  }

  /** `write` gives false when there is no such thing, and then nobody is added to the list of people either. */
  private async save(projectId: string, person: EventPerson, write: (tx: Queryable, personId: string) => Promise<boolean>): Promise<void> {
    await checkSignature(this.keys, projectId, person);
    await this.db.transaction(async (tx) => {
      await keepProject(tx, projectId);
      const { id, merged_into } = await this.people.lock(tx, person.type === 'known' ? 'external_id' : 'anonymous_id', projectId, person.id);
      if (!(await write(tx, merged_into ?? id))) throw new ApiError('not_found');
    });
  }
}
