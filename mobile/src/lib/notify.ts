// Two local notifications a day, scheduled a week ahead every time the app opens: "your day is ready" at 9 pm, and
// "film what you're doing right now" at a daytime moment worked out from the date. Clearing everything first and
// scheduling again makes it safe to call any number of times.
// Pushes from the server (supabase/functions/push): a friend's nudge, and a reel made or failed while the app was away.
// This phone's APNs token is saved for the signed-in account on every open, and dropped on sign out.
import * as Notifications from 'expo-notifications';

import { supabase } from './supabase';
import { nudgeTime, REEL_HOUR } from './time';

/** What a notification carries: a nudge, a reel ready (its id), a make that failed for good (server pushes, in the
 *  payload's "body"), or the daily "film what you're doing" reminder (local). A tap opens its page (_layout.tsx). */
export type PushData = { type?: 'nudge' | 'reel' | 'failed' | 'film'; reelId?: string | null };
export const pushData = (n: Notifications.Notification | undefined) => (n?.request.content.data ?? {}) as PushData;

// With the app open a nudge still shows; a reel's push does not, since the app already shows the reel coming in.
Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    const show = pushData(n).type === 'nudge';
    return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
  },
});

let token: string | null = null; // this phone's APNs token, once saved

/** Saves this phone's push token for the signed-in account. Does nothing without permission or an account. */
async function registerPush() {
  const { data } = await Notifications.getDevicePushTokenAsync();
  if (typeof data !== 'string') return;
  // A debug build is signed for Apple's development push servers, TestFlight and the App Store for the real ones.
  const { error } = await supabase.rpc('save_push_token', { token: data, sandbox: __DEV__ });
  if (!error) token = data;
}

/** Before signing out: this phone stops getting the account's pushes. */
export async function dropPush() {
  if (token) await Promise.resolve(supabase.rpc('drop_push_token', { token })).catch(() => {});
  token = null;
}

const DAYS = 7;

/** Asks for permission (the system prompt, once) and schedules the week when granted. */
export async function askNotifications(): Promise<boolean> {
  const { granted } = await Notifications.requestPermissionsAsync();
  if (granted) await scheduleWeek();
  return granted;
}

/** Replaces whatever is scheduled with the next 7 days of both notifications. Does nothing without permission. */
export async function scheduleWeek(now = new Date()): Promise<void> {
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  registerPush().catch(() => {}); // the token can change, and the account too: saved again on every open
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (let d = 0; d < DAYS; d++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
    const plan: [Date, string, string, PushData][] = [
      [nudgeTime(day), "film what you're doing right now.", "it goes in tonight's reel.", { type: 'film' }],
      [new Date(day.getFullYear(), day.getMonth(), day.getDate(), REEL_HOUR), 'your day is ready.', "open RUSHES and make tonight's reel.", {}],
    ];
    for (const [date, title, body, data] of plan) {
      if (date > now) {
        await Notifications.scheduleNotificationAsync({
          content: { title, body, data },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
        });
      }
    }
  }
}
