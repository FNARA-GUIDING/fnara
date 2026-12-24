import { AuthClient } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';

/** Only the sign-in part of Supabase. `createClient` would add its database, storage and realtime clients to the first load, and the dashboard asks our API instead. */
export function createAuthClient() {
  const { supabaseUrl, supabaseAnonKey } = environment;
  return new AuthClient({
    url: `${supabaseUrl.replace(/\/+$/, '')}/auth/v1`,
    headers: { Authorization: `Bearer ${supabaseAnonKey}`, apikey: supabaseAnonKey },
    // The name that `createClient` uses, so that people stay signed in.
    storageKey: `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`,
  });
}
