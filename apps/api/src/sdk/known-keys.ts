import { Injectable } from '@nestjs/common';
import { Database } from '../database.js';

/** A change made through another instance of the API counts after this. Together with the request itself, well under a minute. */
const FRESH_MS = 30_000;
const MAX_ENTRIES = 10_000;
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
  private readonly entries = new Map<string, { until: number; key: Promise<KnownKey | undefined> }>();

  constructor(private readonly db: Database) {}

  async find(value: unknown): Promise<KnownKey | undefined> {
    if (typeof value !== 'string' || !WELL_FORMED.test(value)) return undefined;
    let entry = this.entries.get(value);
    if (!entry || entry.until <= Date.now()) {
      // Counted from before the query, so an answer is never older than it seems.
      const fresh = (entry = { until: Date.now() + FRESH_MS, key: this.load(value) });
      // Deleted first: a map keeps the place of a key it has, and the oldest goes when there are too many.
      this.entries.delete(value);
      this.entries.set(value, fresh);
      if (this.entries.size > MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value!);
      fresh.key.catch(() => this.entries.get(value) === fresh && this.entries.delete(value));
    }
    const key = await entry.key;
    return key?.validUntil && key.validUntil.getTime() <= Date.now() ? undefined : key;
  }

  /** After a change to keys or websites. Everything goes: changes are rare, and it all comes back with one query per key. */
  forget(): void {
    this.entries.clear();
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
