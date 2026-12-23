import { Inject, Injectable } from '@nestjs/common';
import { isIPv6 } from 'node:net';
import { eventPersonSchema } from '@fnara/contracts/schemas';

const WINDOW_MS = 60_000;

export interface Limits {
  person: number;
  address: number;
  key: number;
}

/** Requests in a minute, for one project and one instance of the API. */
export const LIMITS = Symbol('LIMITS');
export const DEFAULT_LIMITS: Limits = {
  /** The SDK sends every few seconds. */
  person: 120,
  /** A whole office can share one. */
  address: 1_200,
  key: 30_000,
};

/**
 * Counts in memory. Every count belongs to one project, so a busy project, or someone who attacks it,
 * never uses up what another project may do, not even from the same address.
 */
@Injectable()
export class RateLimits {
  private counts = new Map<string, number>();
  private windowEnds = 0;

  constructor(@Inject(LIMITS) private readonly limits: Limits) {}

  /** False when there were too many. A refused request does not count for the wider limits, so one person cannot use up the project's. */
  allow(projectId: string, address: string | undefined, person: unknown): boolean {
    if (Date.now() >= this.windowEnds) {
      this.counts = new Map();
      this.windowEnds = Date.now() + WINDOW_MS;
    }
    const who = eventPersonSchema.safeParse(person).data;
    return (
      (!who || this.take(`${projectId} person ${who.type} ${who.id}`, this.limits.person)) &&
      this.take(`${projectId} address ${network(address)}`, this.limits.address) &&
      this.take(`${projectId} key`, this.limits.key)
    );
  }

  private take(name: string, limit: number): boolean {
    const count = this.counts.get(name) ?? 0;
    if (count >= limit) return false;
    this.counts.set(name, count + 1);
    return true;
  }
}

/** One customer gets a whole /64 of IPv6 addresses, so those count as one. */
export function network(address = ''): string {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (v4 || !isIPv6(address)) return v4 ?? address;
  const [head = '', tail] = address.split('::');
  const groups = head.split(':').filter(Boolean);
  if (tail !== undefined) while (groups.length < 4) groups.push('0');
  return groups.slice(0, 4).join(':');
}
