import { Body, Controller, Delete, Get, HttpCode, Post, Query } from '@nestjs/common';
import type { AllowedWebsite, Websites } from '@fnara/contracts';
import { websiteSchema } from '@fnara/contracts/schemas';
import type { z } from 'zod';
import { CurrentProjectId } from '../access/access.js';
import { Database } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { KnownKeys } from '../sdk/known-keys.js';
import { covers } from './origins.js';

const MAX_WEBSITES = 100;
type Website = z.infer<typeof websiteSchema>;

interface TurnedAwayRow {
  origin: string;
  count: number;
  first_seen_at: Date;
  last_seen_at: Date;
}

/** Which websites may use the project's public key. */
@Controller('v1/projects/:projectId/websites')
export class WebsitesController {
  constructor(
    private readonly db: Database,
    private readonly knownKeys: KnownKeys,
  ) {}

  @Get()
  async list(@CurrentProjectId() projectId: string): Promise<Websites> {
    const [allowed, turnedAway] = await Promise.all([
      this.db.query<{ origin: string; created_at: Date }>('select origin, created_at from allowed_origins where project_id = $1 order by created_at, origin', [projectId]),
      this.db.query<TurnedAwayRow>(
        `select origin, count::float8 as count, first_seen_at, last_seen_at from turned_away_origins
         where project_id = $1 and ignored_at is null order by last_seen_at desc, origin`,
        [projectId],
      ),
    ]);
    return {
      allowed: allowed.map(({ origin, created_at }) => ({ origin, createdAt: created_at.toISOString() })),
      turnedAway: turnedAway
        // Another instance of the API can still write one down just after it was allowed.
        .filter(({ origin }) => !allowed.some((website) => covers(website.origin, origin)))
        .map(({ origin, count, first_seen_at, last_seen_at }) => ({
          origin,
          count,
          firstSeenAt: first_seen_at.toISOString(),
          lastSeenAt: last_seen_at.toISOString(),
        })),
    };
  }

  /** Also how a website that was turned away gets allowed: it leaves that list. */
  @Post()
  async add(@CurrentProjectId() projectId: string, @Body({ schema: websiteSchema }) { origin }: Website): Promise<AllowedWebsite> {
    const website = await this.db.transaction(async (tx) => {
      await tx.query(
        `insert into allowed_origins (project_id, origin)
         select $1, $2 where (select count(*) from allowed_origins where project_id = $1) < ${MAX_WEBSITES}
         on conflict do nothing`,
        [projectId, origin],
      );
      const [added] = await tx.query<{ created_at: Date }>('select created_at from allowed_origins where project_id = $1 and origin = $2', [projectId, origin]);
      if (!added) throw new ApiError('conflict', `A workspace can have ${MAX_WEBSITES} websites. Remove one first, or use https://*.example.com for many subdomains.`);

      const refused = await tx.query<{ origin: string }>('select origin from turned_away_origins where project_id = $1', [projectId]);
      const nowAllowed = refused.map((row) => row.origin).filter((other) => covers(origin, other));
      await tx.query('delete from turned_away_origins where project_id = $1 and origin = any($2)', [projectId, nowAllowed]);
      return { origin, createdAt: added.created_at.toISOString() };
    });
    this.knownKeys.forget();
    return website;
  }

  /** `?origin=https://app.example.com`: an address does not fit in a path. */
  @Delete()
  @HttpCode(204)
  async remove(@CurrentProjectId() projectId: string, @Query({ schema: websiteSchema }) { origin }: Website): Promise<void> {
    const removed = await this.db.query('delete from allowed_origins where project_id = $1 and origin = $2 returning origin', [projectId, origin]);
    this.knownKeys.forget();
    if (!removed.length) throw new ApiError('not_found', 'This website is not in the list.');
  }

  /** Still refused, but no longer shown as turned away. */
  @Post('ignore')
  @HttpCode(204)
  async ignore(@CurrentProjectId() projectId: string, @Body({ schema: websiteSchema }) { origin }: Website): Promise<void> {
    const ignored = await this.db.query('update turned_away_origins set ignored_at = now() where project_id = $1 and origin = $2 returning origin', [projectId, origin]);
    if (!ignored.length) throw new ApiError('not_found', 'This website is not in the list.');
  }
}
