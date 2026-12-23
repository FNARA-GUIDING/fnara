/** `public` is in the snippet. `signing` proves on the customer's server who a person is. */
export type ProjectKeyKind = 'public' | 'signing';

export interface ProjectKey {
  kind: ProjectKeyKind;
  /** Null for a signing secret, except in the answer that creates it: it is shown once. */
  value: string | null;
  createdAt: string;
  /** When a replaced key stops working. Null: the current key. */
  validUntil: string | null;
}

/** Replaces the current key, or makes the first one. */
export interface NewProjectKey {
  kind: ProjectKeyKind;
  /** How long the keys before it keep working. 0 stops them now. */
  keepOldForDays: number;
}
