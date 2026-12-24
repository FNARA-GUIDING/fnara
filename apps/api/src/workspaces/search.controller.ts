import { Controller, Get, Query } from '@nestjs/common';
import type { SearchRequest, SearchResults } from '@fnara/contracts';
import { searchRequestSchema } from '@fnara/contracts/schemas';
import { CurrentProjectId } from '../access/access.js';
import { Database } from '../database.js';

/** Of each kind. More would not fit on a phone. */
const MOST = 6;

/** For the search box in the top bar. */
@Controller('v1/projects/:projectId/search')
export class SearchController {
  constructor(private readonly db: Database) {}

  @Get()
  async search(@CurrentProjectId() projectId: string, @Query({ schema: searchRequestSchema }) { text }: SearchRequest): Promise<SearchResults> {
    const [guides, articles, people] = await Promise.all([
      this.db.query<SearchResults['guides'][number]>(
        `select i.id, i.name, f.type from content_items i join flows f on f.project_id = i.project_id and f.id = i.id
         where i.project_id = $1 and i.stage <> 'archived' and position(lower($2) in lower(i.name)) > 0
         order by i.draft_saved_at desc, i.id limit ${MOST}`,
        [projectId, text],
      ),
      this.db.query<SearchResults['articles'][number]>(
        `select id, title from (
           select id, stage, draft_saved_at, coalesce(nullif(draft ->> 'title', ''), name) as title from content_items where project_id = $1 and kind = 'article'
         ) a
         where stage <> 'archived' and position(lower($2) in lower(title)) > 0
         order by draft_saved_at desc, id limit ${MOST}`,
        [projectId, text],
      ),
      // Seen last first. People the app never named are only a random id.
      this.db.query<SearchResults['people'][number]>(
        `select id, coalesce(nullif(traits ->> 'name', ''), nullif(traits ->> 'email', ''), external_id) as name, traits ->> 'email' as email from end_users
         where project_id = $1 and external_id is not null and merged_into is null
           and position(lower($2) in lower(concat_ws(E'\\n', traits ->> 'name', traits ->> 'email', external_id))) > 0
         order by last_seen_at desc, id limit ${MOST}`,
        [projectId, text],
      ),
    ]);
    return { guides, articles, people };
  }
}
