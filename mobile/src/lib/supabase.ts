// The one Supabase client. The session lives in AsyncStorage, so a relaunch stays signed in. Config comes from
// mobile/.env (see .env.example); the anon key is public by design, the rows are guarded by RLS.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

/** False when mobile/.env has no Supabase values: the store says so instead of the app crashing at launch. */
export const configured = !!url && !!key;

export const supabase = createClient(url || 'http://localhost', key || 'unset', {
  auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
});

// The client cannot tell when a phone app is in front, so it is told: refresh tokens only while the app is open.
AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});

export const google = { ios: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID, web: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID };
/** The build only has the Google plugin (its URL scheme) when the iOS client id is set; without it the button hides.
 *  Android needs only the web client id, which its sign-in asks Google for a token for. */
export const hasGoogle = Platform.OS === 'android' ? !!google.web : !!google.ios;

/**
 * The voice relay (supabase/functions/voice) as the on-phone maker calls it: its URL, your token and the public key.
 * The make puts this token on every line it voices, minutes on, so one with under 10 minutes left is refreshed first.
 */
export async function voiceRelay() {
  let { session } = (await supabase.auth.getSession()).data;
  if (session && (session.expires_at ?? 0) * 1000 - Date.now() < 10 * 60_000) {
    session = (await supabase.auth.refreshSession().catch(() => null))?.data.session ?? session;
  }
  return { voiceUrl: `${url}/functions/v1/voice`, token: session?.access_token ?? '', apikey: key ?? '' };
}

/**
 * POSTs to an Edge Function route ('media/urls', 'account/delete') with the user's token. Throws on any failure,
 * with the function's own `{ error }` text when it sent one (an HTTP error otherwise only says "non-2xx").
 */
export async function call<T>(route: string, body: object): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>(route, { body });
  if (error) {
    const sent = await error.context?.json?.().catch(() => null);
    throw new Error(typeof sent?.error === 'string' ? sent.error : error.message);
  }
  return data as T;
}
