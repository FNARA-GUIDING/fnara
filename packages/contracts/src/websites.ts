/** Answer of `GET /v1/projects/:projectId/websites`. */
export interface Websites {
  allowed: AllowedWebsite[];
  /** Websites that used the public key and were refused, latest first. Without the ignored ones. */
  turnedAway: TurnedAwayWebsite[];
}

export interface AllowedWebsite {
  /** `https://app.example.com`, `https://*.example.com` or `http://localhost:4200`. */
  origin: string;
  createdAt: string;
}

export interface TurnedAwayWebsite {
  origin: string;
  /** Requests refused. */
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
}
