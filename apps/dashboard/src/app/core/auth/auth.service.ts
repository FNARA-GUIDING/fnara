import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { Account } from '@fnara/contracts';
import { createClient, type Session } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';

export interface AuthResult {
  error: string | null;
  /** True when sign-up succeeded but the user must confirm their email first. */
  needsConfirmation?: boolean;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly router = inject(Router);
  private readonly client = createClient(environment.supabaseUrl, environment.supabaseAnonKey);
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
  /** False while the person signs out themselves: whoever signs in next starts at the beginning. */
  private comeBack = true;

  constructor() {
    this.client.auth.onAuthStateChange((_event, session) => {
      const wasSignedIn = this.isAuthenticated();
      this._session.set(session);
      // Here, in another tab, or because the sign-in could not be renewed.
      if (wasSignedIn && !session) void this.router.navigate(['/signin'], { queryParams: { returnUrl: this.comeBack ? this.router.url : null } });
    });
    this._ready = this.client.auth.getSession().then(({ data }) => this._session.set(data.session));
  }

  /** Resolves once the stored session has been restored. Guards await this. */
  whenReady(): Promise<void> {
    return this._ready;
  }

  async signIn(email: string, password: string): Promise<AuthResult> {
    const { error } = await this.client.auth.signInWithPassword({ email, password });
    return { error: error?.message ?? null };
  }

  async signUp(name: string, email: string, password: string): Promise<AuthResult> {
    // The confirmation link returns to the app the user signed up from (previews, staging, local),
    // instead of the project's fixed Site URL. The origin must be in Supabase's Redirect URLs list.
    const { data, error } = await this.client.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: window.location.origin, data: { name } },
    });
    if (error) return { error: error.message };
    return { error: null, needsConfirmation: data.session === null };
  }

  /** Null when the sign-in ran out and could not be renewed. */
  async accessToken(): Promise<string | null> {
    const { data } = await this.client.auth.getSession();
    return data.session?.access_token ?? null;
  }

  /** On this device only, which works without a network too. Opens the sign-in page. With `comeBack`, signing in leads back to this page. */
  async signOut({ comeBack = false } = {}): Promise<void> {
    this.comeBack = comeBack;
    await this.client.auth.signOut({ scope: 'local' });
    this.comeBack = true;
  }
}
