import type { FlowType } from './flows.js';

export interface SearchRequest {
  text: string;
}

/** Answer of `GET /v1/projects/:projectId/search`: the best few of each kind. */
export interface SearchResults {
  guides: { id: string; name: string; type: FlowType }[];
  articles: { id: string; title: string }[];
  /** `name` is their email or id when the app sent no name. */
  people: { id: string; name: string; email: string | null }[];
}
