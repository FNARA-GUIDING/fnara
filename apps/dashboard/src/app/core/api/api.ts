import { Injectable, inject } from '@angular/core';
import type { ApiErrorBody } from '@fnara/contracts';
import { environment } from '../../../environments/environment';
import { Toasts } from '../../ui/toasts/toasts';
import { AuthService } from '../auth/auth.service';
import { ApiFailure } from './api-failure';

type Query = Record<string, string | undefined>;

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

  get<T>(path: string, { query = {}, signal }: { query?: Query; signal?: AbortSignal } = {}): Promise<T> {
    const given = Object.entries(query).filter((entry): entry is [string, string] => entry[1] !== undefined);
    return this.send<T>('GET', given.length ? `${path}?${new URLSearchParams(given)}` : path, undefined, signal);
  }

  /** A CSV answer comes as a `Blob`. */
  post<T>(path: string, body?: unknown): Promise<T> {
    return this.send<T>('POST', path, body);
  }

  put<T>(path: string, body: unknown): Promise<T> {
    return this.send<T>('PUT', path, body);
  }

  patch<T>(path: string, body: unknown): Promise<T> {
    return this.send<T>('PATCH', path, body);
  }

  delete<T = void>(path: string, body?: unknown): Promise<T> {
    return this.send<T>('DELETE', path, body);
  }

  private async send<T>(method: string, path: string, body: unknown, signal?: AbortSignal): Promise<T> {
    const token = await this.auth.accessToken();
    // The sign-in could not be renewed. When it was refused, and not just out of reach, the person is on their way to the sign-in page.
    if (!token) throw unreachable();

    let response: Response;
    let answer: unknown;
    try {
      response = await fetch(environment.apiUrl + path, {
        method,
        signal,
        headers: { authorization: `Bearer ${token}`, ...(body !== undefined && { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      // A file, as it is. As text it would lose its first character, which tells Excel that it is UTF-8.
      if (response.ok && response.headers.get('content-type')?.startsWith('text/csv')) return (await response.blob()) as T;
      const text = await response.text();
      answer = text ? JSON.parse(text) : undefined;
    } catch (error) {
      if (signal?.aborted) throw error;
      // No answer, or one that is not from our API.
      throw unreachable();
    }
    if (response.ok) return answer as T;

    if (response.status === 401) {
      this.toasts.show('You were signed out. Sign in again.');
      await this.auth.signOut({ comeBack: true });
    }
    throw isErrorBody(answer) ? new ApiFailure(answer) : unreachable();
  }
}

const unreachable = () => new ApiFailure({ code: 'unreachable', message: 'We could not reach the server. Check your connection and try again.', fields: [] });

const isErrorBody = (answer: unknown): answer is ApiErrorBody => typeof answer === 'object' && answer !== null && 'code' in answer && 'message' in answer;
