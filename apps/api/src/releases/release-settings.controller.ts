import { Body, Controller, Get, Patch } from '@nestjs/common';
import type { Account, ChangeReleaseSettings, ReleaseSettings } from '@fnara/contracts';
import { changeReleaseSettingsSchema } from '@fnara/contracts/schemas';
import { CurrentAccount, CurrentProjectId } from '../access/access.js';
import { Database, type Queryable } from '../database.js';
import { loadSettings } from './live-content.js';
import { assemble } from './release-builder.js';
import { lockProject, requestRelease } from './release-requests.js';

/** Theme, limits and languages. They have no draft: a change goes to people at once. */
@Controller('v1/projects/:projectId/release-settings')
export class ReleaseSettingsController {
  constructor(private readonly db: Database) {}

  @Get()
  get(@CurrentProjectId() projectId: string): Promise<ReleaseSettings> {
    return read(this.db, projectId);
  }

  @Patch()
  change(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @Body({ schema: changeReleaseSettingsSchema }) { theme, frequency, languages }: ChangeReleaseSettings,
  ): Promise<ReleaseSettings> {
    return this.db.transaction(async (tx) => {
      await lockProject(tx, projectId);
      if (theme) await tx.query('update projects set theme = $2 where id = $1', [projectId, JSON.stringify(theme)]);
      if (frequency) {
        await tx.query('update projects set max_per_day = $2, hours_between = $3 where id = $1', [projectId, frequency.maxPerDay, frequency.hoursBetween]);
      }
      if (languages) await saveLanguages(tx, projectId, languages);
      await requestRelease(tx, projectId, me.id);
      return read(tx, projectId);
    });
  }
}

async function saveLanguages(tx: Queryable, projectId: string, { main, others }: ReleaseSettings['languages']): Promise<void> {
  const languages = [main, ...others];
  await tx.query('delete from project_languages where project_id = $1 and code <> all($2::text[])', [projectId, languages.map(({ code }) => code)]);
  // Two main languages are refused, also for a moment.
  await tx.query('update project_languages set is_main = false where project_id = $1 and is_main', [projectId]);
  for (const [position, { code, direction }] of languages.entries()) {
    await tx.query(
      `insert into project_languages (project_id, code, direction, is_main, position) values ($1, $2, $3, $4, $5)
       on conflict (project_id, code) do update set direction = excluded.direction, is_main = excluded.is_main, position = excluded.position`,
      [projectId, code, direction, position === 0, position],
    );
  }
}

/** As they are in the file. */
async function read(db: Queryable, projectId: string): Promise<ReleaseSettings> {
  const { theme, frequency, languages } = assemble({ ...(await loadSettings(db, projectId)), guides: [], updates: [], articles: [], collections: [] }, 1);
  return { theme, frequency, languages: { main: languages.main, others: languages.translations.map(({ code, direction }) => ({ code, direction })) } };
}
