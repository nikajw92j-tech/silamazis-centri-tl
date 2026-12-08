import { createClient } from '@supabase/supabase-js';

const rawUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

// "same-origin" is used by the bundled local server (npm run local), which serves
// the site and a Supabase-compatible API from one address.
const url = rawUrl === 'same-origin' && typeof window !== 'undefined' ? window.location.origin : rawUrl;

export const realtimeAvailable = rawUrl !== 'same-origin';

export const isSupabaseConfigured = Boolean(url && anonKey && !url.includes('YOUR-PROJECT'));

// Only the public anon key lives in the browser. All access control is enforced
// by Row Level Security in the database. The service_role key is never used here.
export const supabase = createClient(url || 'http://localhost:54321', anonKey || 'missing-anon-key', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});
