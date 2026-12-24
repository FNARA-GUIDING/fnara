import { Inject, Injectable } from '@nestjs/common';

const WINDOW_MS = 3_600_000;

export interface EmailLimitValues {
  sender: number;
  recipient: number;
}

/** Emails in an hour, for one instance of the API. */
export const EMAIL_LIMITS = Symbol('EMAIL_LIMITS');
export const DEFAULT_EMAIL_LIMITS: EmailLimitValues = {
  /** Enough to invite a whole team at once. */
  sender: 50,
  /** From everyone together, so that many accounts cannot flood one person. */
  recipient: 5,
};

/** For emails to an address that someone typed: anyone can sign up and type any address. Counts in memory. */
@Injectable()
export class EmailLimits {
  private counts = new Map<string, number>();
  private windowEnds = 0;

  constructor(@Inject(EMAIL_LIMITS) private readonly limits: EmailLimitValues) {}

  /** False when there were too many. Otherwise counts this one. */
  allow(accountId: string, to: string): boolean {
    if (Date.now() >= this.windowEnds) {
      this.counts = new Map();
      this.windowEnds = Date.now() + WINDOW_MS;
    }
    const [sender, recipient] = [`from ${accountId}`, `to ${to}`];
    const [sent, received] = [this.counts.get(sender) ?? 0, this.counts.get(recipient) ?? 0];
    if (sent >= this.limits.sender || received >= this.limits.recipient) return false;
    this.counts.set(sender, sent + 1).set(recipient, received + 1);
    return true;
  }
}
