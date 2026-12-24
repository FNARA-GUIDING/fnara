import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { Account } from '@fnara/contracts';
import type { Session } from '@supabase/supabase-js';
import { createAuthClient } from './auth-client';

export interface AuthResult {
  error: string | null;
  /** True when sign-up succeeded but the user must confirm their email first. */
  needsConfirmation?: boolean;
}

/** The account that opened a password link in this tab. A reload keeps it. */
const RECOVERING = 'fnara.recovering';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly router = inject(Router);
  private readonly client = createAuthClient();
  private readonly _session = signal<Session | null>(null);
  private readonly _ready: Promise<void>;

  readonly session = this._session.asReadonly();
  readonly isAuthenticated = computed(() => this._session() !== null);
  /** Who is signed in. */
  readonly account = computed<Account | null>(() => {
    const user = this._session()?.user;
    if (!user) return null;
    const email = user.email ?? null;
    const name: unknown = user.user_metadata['name'];
    return { id: user.id, email, name: (typeof name === 'string' && name.trim()) || email?.split('@')[0] || 'Your account' };
  });
  private readonly _recovering = signal(sessionStorage.getItem(RECOVERING));
  /** Came here by the link of "Forgot your password?", and has not chosen a new one yet. Being signed in is not enough for that. */
  readonly isRecovering = computed(() => this._recovering() !== null && this._recovering() === this.account()?.id);
  /** False while the person signs out themselves: whoever signs in next starts at the beginning. */
  private comeBack = true;

  constructor() {
    this.client.onAuthStateChange((event, session) => {
      const wasSignedIn = this.isAuthenticated();
      this._session.set(session);
      if (event === 'PASSWORD_RECOVERY') this.setRecovering(session?.user.id ?? null);
      else if (!session) this.setRecovering(null);
      // Here, in another tab, or because the sign-in could not be renewed.
      if (wasSignedIn && !session) void this.router.navigate(['/signin'], { queryParams: { returnUrl: this.comeBack ? this.router.url : null } });
    });
    this._ready = this.client.getSession().then(({ data }) => this._session.set(data.session));
  }

  /** Resolves once the stored session has been restored. Guards await this. */
  whenReady(): Promise<void> {
    return this._ready;
  }

  async signIn(email: string, password: string): Promise<AuthResult> {
    const { error } = await this.client.signInWithPassword({ email, password });
    return { error: error?.message ?? null };
  }

  async signUp(name: string, email: string, password: string): Promise<AuthResult> {
    // The confirmation link returns to the app the user signed up from (previews, staging, local),
    // instead of the project's fixed Site URL. The origin must be in Supabase's Redirect URLs list.
    const { data, error } = await this.client.signUp({
      email,
      password,
      options: { emailRedirectTo: window.location.origin, data: { name } },
    });
    if (error) return { error: error.message };
    return { error: null, needsConfirmation: data.session === null };
  }

  /**
   * Sends a link to choose a new password. Only errors that say nothing about the address are given: no answer, and too
   * many requests from here. The others are logged. Some come up only for addresses that have an account, such as too many
   * emails to one address, so showing them would give it away.
   */
  async sendPasswordLink(email: string): Promise<AuthResult> {
    const { error } = await this.client.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
    if (!error) return { error: null };
    if (error.name === 'AuthRetryableFetchError' && !error.status) return { error: 'We could not reach the server. Check your connection and try again.' };
    if (error.code === 'over_request_rate_limit') return { error: 'Too many tries. Wait a few minutes, then try again.' };
    console.error('The password link may not have been sent', error.code ?? error.status);
    return { error: null };
  }

  /** For whoever is signed in, also by the link in the email. */
  async setPassword(password: string): Promise<AuthResult> {
    const { error } = await this.client.updateUser({ password });
    if (!error) this.setRecovering(null);
    return { error: error?.message ?? null };
  }

  /** Asks for the current password first, so an open laptop is not enough to take over an account. */
  async changePassword(current: string, password: string): Promise<AuthResult> {
    const email = this.account()?.email;
    if (!email) return { error: 'This account has no email address to sign in with.' };
    const { error } = await this.client.signInWithPassword({ email, password: current });
    if (error) return { error: error.code === 'invalid_credentials' ? 'The current password is not right.' : error.message };
    return this.setPassword(password);
  }

  /** A trigger in the database copies the name to the account that teammates see. */
  async rename(name: string): Promise<AuthResult> {
    const { error } = await this.client.updateUser({ data: { name } });
    return { error: error?.message ?? null };
  }

  private setRecovering(id: string | null): void {
    this._recovering.set(id);
    if (id) sessionStorage.setItem(RECOVERING, id);
    else sessionStorage.removeItem(RECOVERING);
  }

  /** Null when the sign-in ran out and could not be renewed. */
  async accessToken(): Promise<string | null> {
    const { data } = await this.client.getSession();
    return data.session?.access_token ?? null;
  }

  /** On this device only, which works without a network too. Opens the sign-in page. With `comeBack`, signing in leads back to this page. */
  async signOut({ comeBack = false } = {}): Promise<void> {
    this.comeBack = comeBack;
    await this.client.signOut({ scope: 'local' });
    this.comeBack = true;
  }
}
