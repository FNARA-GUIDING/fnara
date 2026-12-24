import { Injectable, computed, signal } from '@angular/core';
import { createClient, type Session } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';

export interface AuthResult {
  error: string | null;
  /** True when sign-up succeeded but the user must confirm their email first. */
  needsConfirmation?: boolean;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly client = createClient(environment.supabaseUrl, environment.supabaseAnonKey);
  private readonly _session = signal<Session | null>(null);
  private readonly _ready: Promise<void>;

  readonly session = this._session.asReadonly();
  readonly isAuthenticated = computed(() => this._session() !== null);

  constructor() {
    this.client.auth.onAuthStateChange((_event, session) => this._session.set(session));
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

  async signOut(): Promise<void> {
    await this.client.auth.signOut();
  }
}
