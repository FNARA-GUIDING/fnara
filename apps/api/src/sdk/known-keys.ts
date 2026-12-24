import { Injectable } from '@nestjs/common';
import { Database } from '../database.js';
import { Remembered } from './remembered.js';

const WELL_FORMED = /^pk_[\w-]{1,97}$/;

export interface KnownKey {
  projectId: string;
  /** Allowed websites. */
  origins: string[];
  validUntil: Date | null;
}

/** Public keys and the websites that may use them. Kept in memory for a moment, so that events do not cost a query each. */
@Injectable()
export class KnownKeys {
  private readonly keys = new Remembered((value) => this.load(value));

  constructor(private readonly db: Database) {}

  async find(value: unknown): Promise<KnownKey | undefined> {
    if (typeof value !== 'string' || !WELL_FORMED.test(value)) return undefined;
    const key = await this.keys.get(value);
    return key?.validUntil && key.validUntil.getTime() <= Date.now() ? undefined : key;
  }

  /** After a change to keys or websites. Everything goes: changes are rare, and it all comes back with one query per key. */
  forget(): void {
    this.keys.forget();
  }

  private async load(value: string): Promise<KnownKey | undefined> {
    const [key] = await this.db.query<KnownKey>(
      `select k.project_id as "projectId", k.valid_until as "validUntil",
         array(select origin from allowed_origins where project_id = k.project_id) as origins
       from project_keys k where k.value = $1 and k.kind = 'public'`,
      [value],
    );
    return key;
  }
}
