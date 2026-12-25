import { Injectable, inject } from '@angular/core';
import type { ApiErrorBody } from '@fnara/contracts';
import { environment } from '../../../environments/environment';
import { Toasts } from '../../ui/toasts/toasts';
import { AuthService } from '../auth/auth.service';
import { ApiFailure } from './api-failure';

type Query = Record<string, string | undefined>;
/** `timeout`: give up after this many milliseconds, and count it as `unreachable`. */
type Limit = { timeout?: number };
const PUBLIC_TIMEOUT_MS = 15_000;

/**
 * Every call to our API: adds the sign-in and turns whatever goes wrong into an `ApiFailure`. When the API does not
 * accept the sign-in, the person goes to the sign-in page, and from there back to where they were.
 *
 * To load something for a page, use it in a `resource()` and show `<app-load-state>` until there is a value.
 */
@Injectable({ providedIn: 'root' })
export class Api {
  private readonly auth = inject(AuthService);
  private readonly toasts = inject(Toasts);

  get<T>(path: string, { query = {}, signal, timeout }: { query?: Query; signal?: AbortSignal } & Limit = {}): Promise<T> {
    const given = Object.entries(query).filter((entry): entry is [string, string] => entry[1] !== undefined);
    return this.send<T>('GET', given.length ? `${path}?${new URLSearchParams(given)}` : path, undefined, { signal, timeout });
  }

  /** A CSV answer comes as a `Blob`. */
  post<T>(path: string, body?: unknown, limit?: Limit): Promise<T> {
    return this.send<T>('POST', path, body, limit);
  }

  put<T>(path: string, body: unknown, limit?: Limit): Promise<T> {
    return this.send<T>('PUT', path, body, limit);
  }

  patch<T>(path: string, body: unknown, limit?: Limit): Promise<T> {
    return this.send<T>('PATCH', path, body, limit);
  }

  delete<T = void>(path: string, body?: unknown, limit?: Limit): Promise<T> {
    return this.send<T>('DELETE', path, body, limit);
  }

  private async send<T>(method: string, path: string, body: unknown, { signal, timeout }: { signal?: AbortSignal } & Limit = {}): Promise<T> {
    // From here on: renewing the sign-in can hang too.
    const late = timeout ? AbortSignal.timeout(timeout) : undefined;
    const token = await unless(late, this.auth.accessToken());
    // The sign-in could not be renewed. When it was refused, and not just out of reach, the person is on their way to the sign-in page.
    if (!token) throw unreachable();

    const { response, answer } = await request(method, path, body, { signal, late, token });
    if (response.ok) return answer as T;

    if (response.status === 401) {
      this.toasts.show('You were signed out. Sign in again.');
      await this.auth.signOut({ comeBack: true });
    }
    throw isErrorBody(answer) ? new ApiFailure(answer, Number(response.headers.get('retry-after')) || undefined) : unreachable();
  }
}

/** For what anyone may read. Never sends the sign-in, so an answer cannot depend on it. */
@Injectable({ providedIn: 'root' })
export class PublicApi {
  get<T>(path: string, signal?: AbortSignal): Promise<T> {
    return this.send<T>('GET', path, undefined, signal);
  }

  post<T>(path: string, body: unknown): Promise<T> {
    return this.send<T>('POST', path, body);
  }

  private async send<T>(method: string, path: string, body: unknown, signal?: AbortSignal): Promise<T> {
    const { response, answer } = await request(method, path, body, { signal, late: AbortSignal.timeout(PUBLIC_TIMEOUT_MS) });
    if (response.ok) return answer as T;
    throw isErrorBody(answer) ? new ApiFailure(answer) : unreachable();
  }
}

/** Gives the answer, whatever it says. Without one, or with one that is not from our API, it fails as `unreachable`. */
async function request(
  method: string,
  path: string,
  body: unknown,
  { signal, late, token }: { signal: AbortSignal | undefined; late: AbortSignal | undefined; token?: string },
): Promise<{ response: Response; answer: unknown }> {
  try {
    const response = await fetch(environment.apiUrl + path, {
      method,
      signal: signal && late ? AbortSignal.any([signal, late]) : (signal ?? late),
      headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body !== undefined && { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // A file, as it is. As text it would lose its first character, which tells Excel that it is UTF-8.
    if (response.ok && response.headers.get('content-type')?.startsWith('text/csv')) return { response, answer: await response.blob() };
    const text = await response.text();
    return { response, answer: text ? JSON.parse(text) : undefined };
  } catch (error) {
    if (signal?.aborted) throw error;
    throw unreachable();
  }
}

/** The value, or null when the time is up first. */
const unless = <T>(late: AbortSignal | undefined, value: Promise<T>): Promise<T | null> =>
  late ? Promise.race([value, new Promise<null>((resolve) => late.addEventListener('abort', () => resolve(null), { once: true }))]) : value;

export const unreachable = () => new ApiFailure({ code: 'unreachable', message: 'We could not reach the server. Check your connection and try again.', fields: [] });

const isErrorBody = (answer: unknown): answer is ApiErrorBody => typeof answer === 'object' && answer !== null && 'code' in answer && 'message' in answer;
