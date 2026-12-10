// Two local notifications a day, scheduled a week ahead every time the app opens: the day's three shots at 9 am (the
// list as the phone last had it; one edited in Studio since shows the old words until the app is next opened), and
// "results are in." at 9 pm or as the board goes final if that is sooner (18:00 in SF), which opens the Board. Clearing everything first and scheduling again makes it safe to
// call any number of times.
// The Daily reminders switch in Profile turns both off, on this phone only.
// Pushes from the server (supabase/functions/push): a friend's nudge, a friend request, a comment on your reel, and a
// reel made or failed while the app was away; each can be turned off in Profile (profile_private.push_off).
// This phone's APNs token is saved for the signed-in account on every open, and dropped on sign out. Signing out or
// deleting the account also clears the week of local ones.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';

import { supabase } from './supabase';
import { REEL_HOUR } from './time';
import { keptList, shotsOn } from '@/data/shots';
import { contestDay, resultsAt } from './contest';
import { listed } from './shots';

/** What a notification carries: a nudge, a friend request, a comment (on reelId), a reel ready (its id), a make that
 *  failed for good (server pushes, in the payload's "body"), the daily "film what you're doing" reminder or the 9 pm
 *  results (local). A tap opens its page (_layout.tsx). */
export type PushData = { type?: 'nudge' | 'request' | 'comment' | 'reel' | 'failed' | 'film' | 'results'; reelId?: string | null };
export const pushData = (n: Notifications.Notification | undefined) => (n?.request.content.data ?? {}) as PushData;

// With the app open a nudge, a request or a comment still shows; a reel's push does not, since the app already shows
// the reel coming in.
Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    const show = ['nudge', 'request', 'comment'].includes(pushData(n).type ?? '');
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

/** Signing out or deleting the account: the week of local reminders goes. */
export const cancelWeek = () => Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});

/** Before signing out: this phone stops getting the account's pushes and reminders. */
export async function dropPush() {
  await cancelWeek();
  if (token) await Promise.resolve(supabase.rpc('drop_push_token', { token })).catch(() => {});
  token = null;
}

const DAYS = 7;
const THREE_HOUR = 9; // the morning's three shots
const REMINDERS_OFF = 'rushes.remindersOff';

/** The Daily reminders switch: on unless turned off on this phone. */
export const remindersOn = async () => (await AsyncStorage.getItem(REMINDERS_OFF).catch(() => null)) !== '1';

/** Turns the two daily reminders on or off on this phone, and schedules the week again to match. */
export async function setReminders(on: boolean) {
  await AsyncStorage.setItem(REMINDERS_OFF, on ? '0' : '1');
  await scheduleWeek();
}

/** Asks for permission (the system prompt, once) and schedules the week when granted. */
export async function askNotifications(): Promise<boolean> {
  const { granted } = await Notifications.requestPermissionsAsync();
  if (granted) await scheduleWeek();
  return granted;
}

/** Replaces whatever is scheduled with the next 7 days of both notifications (none with Daily reminders off). Does
 * nothing without permission. */
// One run at a time: two at once (launch calls it twice, and every refresh) both cleared, then both added, so each reminder came twice.
let chain: Promise<void> = Promise.resolve();
export const scheduleWeek = (now?: Date): Promise<void> => (chain = chain.catch(() => {}).then(() => runWeek(now)));

async function runWeek(now = new Date()): Promise<void> {
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  registerPush().catch(() => {}); // the token can change, and the account too: saved again on every open
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (!(await remindersOn())) return;
  const list = await keptList();
  for (let d = 0; d < DAYS; d++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
    const morning = new Date(day.getFullYear(), day.getMonth(), day.getDate(), THREE_HOUR);
    // The words are the contest day's (New York) at that moment, which is the same date anywhere in the US.
    // ponytail: east of New York 9 pm here comes before the board is final; always closesAt() if the app goes abroad.
    const nine = new Date(day.getFullYear(), day.getMonth(), day.getDate(), REEL_HOUR).getTime();
    const results = resultsAt(nine);
    const plan: [Date, string, string, PushData][] = [
      [morning, "today's three.", listed(shotsOn(contestDay(morning.getTime()), list)), {}],
      [new Date(results), 'results are in.', results < nine ? 'see how your three did.' : "see how your three did, then make tonight's reel.", { type: 'results' }],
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
