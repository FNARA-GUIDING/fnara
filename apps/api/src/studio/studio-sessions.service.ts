import { Injectable } from '@nestjs/common';
import type { FlowType, StudioElement, StudioGuide, StudioSession, StudioSlot } from '@fnara/contracts';
import { checkGuideDraft } from '@fnara/contracts/schemas';
import { replaceDraft } from '../content/items.js';
import { Database, type Queryable } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { invalidInput } from '../http/input.pipe.js';
import { network } from '../sdk/rate-limits.js';
import { isAllowed } from './allowed-website.js';
import { setElement } from './slots.js';
import { StudioLimits } from './studio-limits.js';
import { hashToken, newToken } from './studio-tokens.js';

const SESSION_MINUTES = 60;

/** Where a request comes from, checked by the SDK guard. */
export interface Caller {
  projectId: string;
  origin: string;
}

interface Found {
  id: string;
  flowId: string;
  accountId: string;
}

/**
 * One answer for every way a link does not work, and one for every way a session does not: nobody learns whether a token
 * ever existed. The cause is a word for the log, never a part of a token.
 */
const noLink = () =>
  new ApiError('unauthorized', 'This link has been used or has expired. Open the guide in the dashboard and choose "Pick on your site" again.', { cause: 'studio_link' });
const noSession = () =>
  new ApiError('unauthorized', 'This studio session has ended. Open the guide in the dashboard and choose "Pick on your site" again.', { cause: 'studio_session' });

/** A session that may still be used: `s`, for token hash `$1`, project `$2` and website `$3`, of a member and a guide that is not archived. */
const LIVE = `
  from builder_sessions s
  join memberships m on m.project_id = s.project_id and m.account_id = s.account_id
  join content_items i on i.project_id = s.project_id and i.id = s.flow_id and i.stage <> 'archived'
  join flows f on f.project_id = i.project_id and f.id = i.id
  where s.session_hash = $1 and s.project_id = $2 and s.origin = $3 and s.ended_at is null and s.session_expires_at > clock_timestamp()`;
const GUIDE = `i.name, f.type, i.draft, s.slot, greatest(floor(extract(epoch from s.session_expires_at - clock_timestamp())), 0)::int as seconds`;

interface GuideRow {
  name: string;
  type: FlowType;
  draft: object;
  slot: StudioSlot;
  seconds: number;
}

const shown = ({ name, type, draft, slot, seconds }: GuideRow) => ({ guide: { name, type, draft }, slot, expiresInSeconds: seconds }) as StudioGuide;

/** What the studio on the customer's site may do: read one guide, set one element in it, and end. */
@Injectable()
export class StudioSessions {
  constructor(
    private readonly db: Database,
    private readonly limits: StudioLimits,
  ) {}

  async start(caller: Caller, token: string, address: string | undefined): Promise<StudioSession> {
    const limit = `${caller.projectId} ${network(address)}`;
    if (!this.limits.allowStart(limit)) throw new ApiError('too_many_requests');
    try {
      const started = await this.exchange(caller, token);
      this.limits.startWorked(limit);
      return started;
    } catch (error) {
      // Only a link that does not work is a failed start.
      if (!(error instanceof ApiError && error.cause === 'studio_link')) this.limits.startWorked(limit);
      throw error;
    }
  }

  async read(caller: Caller, session: string): Promise<StudioGuide> {
    const [row] = await this.db.query<GuideRow>(`select ${GUIDE} ${LIVE}`, values(caller, session));
    if (!row || !(await isAllowed(this.db, caller.projectId, caller.origin))) throw noSession();
    return shown(row);
  }

  /** Changes one element in the latest draft, so it never undoes what a teammate saved. */
  setElement(caller: Caller, session: string, element: StudioElement): Promise<StudioGuide> {
    return this.db.transactionWithRetry(async (tx) => {
      const found = await this.find(tx, caller, session);
      // Account, member, guide: the order in which deleting an account or a workspace locks them, so neither can
      // deadlock with this. The account is here because saving the guide names it. Nothing of this changes until the end.
      await tx.query('select from accounts where id = $1 for key share', [found.accountId]);
      await tx.query('select from memberships where project_id = $1 and account_id = $2 for key share', [caller.projectId, found.accountId]);
      await tx.query('select from content_items where project_id = $1 and id = $2 for update', [caller.projectId, found.flowId]);
      // Waits for an `end` that is on its way.
      await tx.query('select from builder_sessions where id = $1 for share', [found.id]);
      // Again, now that the account, the member, the guide and the session stay as they are. The allowed websites are not
      // locked: one that is removed from here on stops the next call.
      const [guide] = await tx.query<GuideRow & { revision: number }>(`select ${GUIDE}, i.draft_revision as revision ${LIVE}`, values(caller, session));
      if (!guide || !(await isAllowed(tx, caller.projectId, caller.origin))) throw noSession();

      const draft = setElement(guide.type, guide.draft, guide.slot, element);
      if (!draft) throw new ApiError('conflict', 'What this element was for was removed or changed. Open the studio again from the dashboard.');
      const problems = checkGuideDraft(guide.type, draft);
      if (problems.length > 0) throw invalidInput(problems.map(({ path, message }) => ({ path: ['draft', ...path], message })));
      await replaceDraft(tx, { projectId: caller.projectId, accountId: found.accountId, kind: 'guide', id: found.flowId, revision: guide.revision, draft });
      return shown({ ...guide, draft });
    });
  }

  /** Says nothing about whether there was such a session. */
  async end(caller: Caller, session: string): Promise<void> {
    await this.db.query(
      'update builder_sessions set ended_at = now() where session_hash = $1 and project_id = $2 and origin = $3 and ended_at is null',
      values(caller, session),
    );
  }

  private async exchange(caller: Caller, token: string): Promise<StudioSession> {
    const { projectId, origin } = caller;
    return this.db.transaction(async (tx) => {
      if (!(await isAllowed(tx, projectId, origin))) throw noLink();
      const session = newToken();
      // One statement, so of two at the same moment only one gets the row. A removed member or a deleted guide took it along.
      const [used] = await tx.query(
        `update builder_sessions s set used_at = now(), session_hash = $4, session_expires_at = now() + make_interval(mins => ${SESSION_MINUTES})
         where s.token_hash = $1 and s.project_id = $2 and s.origin = $3 and s.used_at is null and s.expires_at > now()
           and exists (select from content_items i where i.project_id = s.project_id and i.id = s.flow_id and i.stage <> 'archived')
         returning s.id`,
        [hashToken(token), projectId, origin, hashToken(session)],
      );
      if (!used) throw noLink();
      const [row] = await tx.query<GuideRow>(`select ${GUIDE} ${LIVE}`, values(caller, session));
      if (!row) throw noLink();
      return { session, ...shown(row) };
    });
  }

  private async find(db: Queryable, caller: Caller, session: string): Promise<Found> {
    const [found] = await db.query<Found>(`select s.id, s.flow_id as "flowId", s.account_id as "accountId" ${LIVE}`, values(caller, session));
    if (!found) throw noSession();
    return found;
  }
}

const values = ({ projectId, origin }: Caller, session: string) => [hashToken(session), projectId, origin];
