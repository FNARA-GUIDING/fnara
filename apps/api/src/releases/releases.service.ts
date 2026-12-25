import { Injectable } from '@nestjs/common';
import type { ReleaseInfo, Releases, WaitingChanges } from '@fnara/contracts';
import { PUBLISHED_REVISION } from '../content/items.js';
import { Database } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { ReleaseFiles } from './release-files.js';
import { findReleases, lockProject, requestRelease } from './release-requests.js';

@Injectable()
export class ReleasesService {
  constructor(
    private readonly db: Database,
    private readonly files: ReleaseFiles,
  ) {}

  async list(projectId: string): Promise<Releases> {
    return { pointerUrl: this.files.pointerUrl(projectId), releases: await findReleases(this.db, projectId) };
  }

  /** Without the paused ones: publishing those would also start them again. */
  async waiting(projectId: string): Promise<WaitingChanges> {
    const [waiting] = await this.db.query<WaitingChanges>(
      `select count(*)::int as count from content_items i join content_versions v on v.id = i.live_version_id
       where i.project_id = $1 and i.stage = 'published' and i.draft_revision > ${PUBLISHED_REVISION('v')}`,
      [projectId],
    );
    return waiting!;
  }

  /** For after a failure. */
  build(projectId: string, accountId: string): Promise<ReleaseInfo> {
    return this.db.transaction(async (tx) => {
      await lockProject(tx, projectId);
      return requestRelease(tx, projectId, accountId);
    });
  }

  /** Moves the pointer now, and drops what was on its way. The next change to what is live builds a newer release again. */
  goBack(projectId: string, number: number): Promise<ReleaseInfo> {
    return this.db.transaction(async (tx) => {
      await lockProject(tx, projectId);
      const [release] = await tx.query<{ id: string; storage_key: string }>(
        `select id, storage_key from releases where project_id = $1 and number = $2 and state = 'ready'`,
        [projectId, number],
      );
      if (!release) throw new ApiError('not_found', 'There is no finished release with this number.');
      await tx.query(`update releases set state = 'skipped', finished_at = now() where project_id = $1 and state in ('queued', 'building')`, [projectId]);
      await tx.query('update projects set live_release_id = $2 where id = $1', [projectId, release.id]);
      const [info] = await findReleases(tx, projectId, number);
      // Last, so that nothing can still go wrong here after people get it.
      await this.files.pointTo(projectId, number, release.storage_key);
      return info!;
    });
  }
}
