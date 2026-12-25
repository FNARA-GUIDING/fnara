import type { ApiErrorBody, ApiErrorCode, ApiErrorField } from '@fnara/contracts';

/** The only error that `Api` throws, apart from a request that was given up. Its message can be shown as it is. */
export class ApiFailure extends Error {
  override readonly name = 'ApiFailure';
  /** `unreachable`: no answer, for example without a network. */
  readonly code: ApiErrorCode | 'unreachable';
  /** For `invalid_input`: what to correct. */
  readonly fields: ApiErrorField[];

  constructor(
    { code, message, fields }: Omit<ApiErrorBody, 'code'> & { code: ApiFailure['code'] },
    /** Seconds, when the answer said how long to wait before asking again. */
    readonly retryAfter?: number,
  ) {
    super(message);
    this.code = code;
    this.fields = fields;
  }
}

/** For the few places that have only an `unknown` error. */
export const failureMessage = (error: unknown): string =>
  error instanceof ApiFailure ? error.message : 'Something went wrong. Try again in a moment.';
