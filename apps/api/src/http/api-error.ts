import type { ApiErrorBody, ApiErrorCode, ApiErrorField } from '@fnara/contracts';

const DEFAULTS: Record<ApiErrorCode, { status: number; message: string }> = {
  bad_request: { status: 400, message: 'The request could not be read. Check its format and try again.' },
  invalid_input: { status: 400, message: 'Some values are missing or wrong. Correct them and try again.' },
  unauthorized: { status: 401, message: 'Sign in to continue.' },
  forbidden: { status: 403, message: 'Your role does not allow this. Ask an owner of the workspace.' },
  not_found: { status: 404, message: 'This does not exist, or you have no access to it.' },
  conflict: { status: 409, message: 'This was changed in the meantime. Reload and try again.' },
  too_large: { status: 413, message: 'This is too large to send. Make it smaller and try again.' },
  too_many_requests: { status: 429, message: 'Too many requests. Wait a moment and try again.' },
  internal: { status: 500, message: 'Something went wrong on our side. Try again in a moment.' },
  unavailable: { status: 503, message: 'The service is not available right now. Try again in a moment.' },
};

/** The only error whose message reaches the caller. Anything else is answered with a default message. */
export class ApiError extends Error {
  override name = 'ApiError';
  readonly status: number;
  readonly fields: ApiErrorField[];

  constructor(readonly code: ApiErrorCode, message = DEFAULTS[code].message, options: ErrorOptions & { fields?: ApiErrorField[] } = {}) {
    super(message, options);
    this.status = DEFAULTS[code].status;
    this.fields = options.fields ?? [];
  }

  get body(): ApiErrorBody {
    return { code: this.code, message: this.message, fields: this.fields };
  }
}

/** The error for a status set by Nest or Express, such as an unknown route or JSON that cannot be parsed. */
export function errorForStatus(status: number): ApiError {
  const code = (Object.keys(DEFAULTS) as ApiErrorCode[]).find((c) => DEFAULTS[c].status === status);
  return new ApiError(code ?? (status < 500 ? 'bad_request' : 'internal'));
}
