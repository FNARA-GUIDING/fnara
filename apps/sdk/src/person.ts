import type { EventPerson, Traits, TraitValue } from '@fnara/contracts';
import { storage } from './storage.js';
import { uuid } from './uuid.js';

export interface IdentifyOptions {
  /** HMAC-SHA256 of the id as hex, made on the customer's server. */
  hash?: string;
}

export interface PersonStore {
  current(): EventPerson;
  traits(): Traits;
  /** The anonymous person this one was before `identify`, so the server can merge the two. */
  mergeFrom(): string | undefined;
  /** The server moved what this anonymous person did: it is not asked to again. */
  merged(anonymousId: string): void;
  /** Returns true when a different known person took over. */
  identify(id: string, traits?: Record<string, unknown>, options?: IdentifyOptions): boolean;
  reset(): void;
}

export function createPersonStore(projectKey: string): PersonStore {
  const key = `fnara:${projectKey}:anonymous`;
  let known: (EventPerson & { type: 'known' }) | undefined;
  let traits: Traits = {};
  const stored = storage.get(key);
  let anonymousId = stored && /^[\w-]{1,64}$/.test(stored) ? stored : undefined;

  return {
    current() {
      if (known) return known;
      // Made on first use, so a page that identifies at once leaves no anonymous person behind.
      if (!anonymousId) {
        anonymousId = uuid();
        storage.set(key, anonymousId);
      }
      return { type: 'anonymous', id: anonymousId };
    },
    traits: () => traits,
    mergeFrom: () => (known ? anonymousId : undefined),
    merged(id) {
      if (anonymousId === id) anonymousId = undefined;
    },
    identify(rawId, rawTraits, options) {
      const id = String(rawId ?? '');
      if (!id.trim() || id.length > 200) return false;
      const changed = known !== undefined && known.id !== id;
      if (changed) {
        traits = {};
        anonymousId = undefined;
      }
      // A later call that only adds traits keeps the hash.
      const hash = options?.hash ?? (changed ? undefined : known?.hash);
      known = { type: 'known', id, ...(hash ? { hash } : {}) };
      traits = { ...traits, ...cleanTraits(rawTraits) };
      storage.remove(key);
      return changed;
    },
    reset() {
      known = undefined;
      traits = {};
      anonymousId = undefined;
      storage.remove(key);
    },
  };
}

/** Keeps the values the contract allows. */
function cleanTraits(input: Record<string, unknown> | undefined): Traits {
  const isTrait = (entry: [string, unknown]): entry is [string, TraitValue] =>
    entry[1] === null || ['string', 'boolean'].includes(typeof entry[1]) || Number.isFinite(entry[1]);
  return Object.fromEntries(Object.entries(input ?? {}).filter(isTrait));
}
