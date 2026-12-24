import { Inject, Injectable } from '@nestjs/common';
import type { ProjectKey, ProjectKeyKind } from '@fnara/contracts';
import { randomBytes } from 'node:crypto';
import { Database, type Queryable } from '../database.js';
import { ENV, type Env } from '../env.js';
import { ApiError } from '../http/api-error.js';
import { KnownKeys } from '../sdk/known-keys.js';
import { Remembered } from '../sdk/remembered.js';
import { open, seal } from './secret-box.js';

const PREFIX: Record<ProjectKeyKind, string> = { public: 'pk_', signing: 'sk_' };

interface Row {
  kind: ProjectKeyKind;
  value: string;
  created_at: Date;
  valid_until: Date | null;
}

@Injectable()
export class ProjectKeys {
  private readonly secrets = new Remembered((projectId) => this.loadSecrets(projectId));

  constructor(
    private readonly db: Database,
    private readonly knownKeys: KnownKeys,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** The keys that work now. */
  async list(projectId: string): Promise<ProjectKey[]> {
    const rows = await this.db.query<Row>(
      `select kind, value, created_at, valid_until from project_keys
       where project_id = $1 and (valid_until is null or valid_until > now()) order by kind, created_at desc`,
      [projectId],
    );
    return rows.map((row) => shown(row, row.kind === 'public' ? row.value : null));
  }

  async replace(projectId: string, kind: ProjectKeyKind, keepOldForDays: number): Promise<ProjectKey> {
    const key = await this.db.transaction(async (tx) => {
      // One at a time, or two would both become the current key.
      await tx.query('select 1 from projects where id = $1 for no key update', [projectId]);
      // Keys replaced earlier too, so that 0 days stops every key before this one. None gets longer than it had.
      await tx.query(
        `update project_keys set valid_until = least(valid_until, now() + make_interval(days => $3)) where project_id = $1 and kind = $2`,
        [projectId, kind, keepOldForDays],
      );
      return this.create(tx, projectId, kind);
    });
    this.knownKeys.forget();
    this.secrets.forget();
    return key;
  }

  /** The first key of its kind: a new project needs a public one. Fails when there is a current key already. */
  async create(tx: Queryable, projectId: string, kind: ProjectKeyKind): Promise<ProjectKey> {
    const value = PREFIX[kind] + randomBytes(24).toString('base64url');
    const stored = kind === 'public' ? value : seal(value, this.secretsKey(), projectId);
    const [row] = await tx.query<Row>(
      'insert into project_keys (project_id, kind, value) values ($1, $2, $3) returning kind, value, created_at, valid_until',
      [projectId, kind, stored],
    );
    return shown(row!, value);
  }

  /** Every signing secret that works now, the current one first. None: people need no signature. Remembered for a moment. */
  signingSecrets(projectId: string): Promise<string[]> {
    return this.secrets.get(projectId);
  }

  private async loadSecrets(projectId: string): Promise<string[]> {
    const rows = await this.db.query<Row>(
      `select value from project_keys
       where project_id = $1 and kind = 'signing' and (valid_until is null or valid_until > now()) order by valid_until desc nulls first`,
      [projectId],
    );
    return rows.map(({ value }) => open(value, this.secretsKey(), projectId));
  }

  private secretsKey(): Buffer {
    const key = this.env.API_SECRETS_KEY;
    if (!key) throw new ApiError('unavailable', 'Signing secrets are not set up on this server.', { cause: 'API_SECRETS_KEY is not set' });
    return key;
  }
}

const shown = ({ kind, created_at, valid_until }: Row, value: string | null): ProjectKey => ({
  kind,
  value,
  createdAt: created_at.toISOString(),
  validUntil: valid_until?.toISOString() ?? null,
});
