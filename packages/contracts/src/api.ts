/** What the dashboard and the API share about signing in and errors. */

export type MemberRole = 'owner' | 'editor';

export interface Account {
  id: string;
  email: string | null;
  name: string;
}

export type ApiErrorCode =
  | 'bad_request'
  | 'invalid_input'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'too_large'
  | 'too_many_requests'
  | 'internal'
  | 'unavailable';

/** Every error answer of the API has this body. */
export interface ApiErrorBody {
  code: ApiErrorCode;
  /** Can be shown to people as it is. */
  message: string;
  /** For `invalid_input`: what to correct. Otherwise empty. */
  fields: ApiErrorField[];
}

export interface ApiErrorField {
  /** `steps.0.title`. Empty when the whole input is wrong. */
  path: string;
  message: string;
}
