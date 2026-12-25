import { Injectable } from '@nestjs/common';
import type { FlowType, GuideStage, NewStudioLink, StudioLink } from '@fnara/contracts';
import { Database } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { missing } from '../content/items.js';
import { invalidInput } from '../http/input.pipe.js';
import { isAllowed } from './allowed-website.js';
import { setElement } from './slots.js';
import { isSafePage, studioAddress } from './studio-address.js';
import { StudioLimits } from './studio-limits.js';
import { hashToken, newToken } from './studio-tokens.js';

const LINK_MINUTES = 5;

/** For the dashboard: makes the one-time links that open the studio. */
@Injectable()
export class StudioLinks {
  constructor(
    private readonly db: Database,
    private readonly limits: StudioLimits,
  ) {}

  create(projectId: string, accountId: string, guideId: string, { pageUrl, slot }: NewStudioLink): Promise<StudioLink> {
    const page = new URL(pageUrl);
    const refuse = (message: string) => invalidInput([{ path: ['pageUrl'], message }]);
    if (!isSafePage(page)) throw refuse('Use an https address, or http on localhost');

    return this.db.transaction(async (tx) => {
      // Keeps the membership and the guide until the link is stored. The member first, as when a workspace is deleted.
      const [member] = await tx.query('select from memberships where project_id = $1 and account_id = $2 for key share', [projectId, accountId]);
      if (!member) throw new ApiError('not_found', 'This workspace does not exist, or you are not a member of it.');
      const [guide] = await tx.query<{ type: FlowType; stage: GuideStage; draft: object }>(
        `select f.type, i.stage, i.draft from content_items i join flows f on f.project_id = i.project_id and f.id = i.id
         where i.project_id = $1 and i.id = $2 and i.kind = 'guide' for key share of i`,
        [projectId, guideId],
      );
      if (!guide) throw missing('guide');
      if (guide.stage === 'archived') throw new ApiError('conflict', 'This guide is archived. Unarchive it to change it.');
      // Any element would do: this only asks whether there is a place for one.
      if (!setElement(guide.type, guide.draft, slot, { selectors: [], grade: 'missing' })) {
        throw new ApiError('conflict', 'The guide no longer asks for this element. Reload it, and save your changes first.');
      }
      if (!(await isAllowed(tx, projectId, page.origin))) throw refuse('This website is not allowed. Add it to the allowed websites of the workspace first.');
      if (!this.limits.allowLink(accountId)) throw new ApiError('too_many_requests');

      const token = newToken();
      await tx.query(
        `insert into builder_sessions (project_id, flow_id, account_id, origin, slot, token_hash, expires_at)
         values ($1, $2, $3, $4, $5, $6, now() + make_interval(mins => ${LINK_MINUTES}))`,
        [projectId, guideId, accountId, page.origin, JSON.stringify(slot), hashToken(token)],
      );
      return { url: studioAddress(page, token) };
    });
  }
}
