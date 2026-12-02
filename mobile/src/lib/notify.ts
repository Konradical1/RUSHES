// Two local notifications a day, scheduled a week ahead every time the app opens: "your day is ready" at 9 pm, and
// "film what you're doing right now" at a daytime moment worked out from the date. Clearing everything first and
// scheduling again makes it safe to call any number of times.
// ponytail: local notifications; remote push when the Apple push key exists
import * as Notifications from 'expo-notifications';

import { nudgeTime, REEL_HOUR } from './time';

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
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (let d = 0; d < DAYS; d++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
    const plan: [Date, string, string][] = [
      [nudgeTime(day), "film what you're doing right now.", "it goes in tonight's reel."],
      [new Date(day.getFullYear(), day.getMonth(), day.getDate(), REEL_HOUR), 'your day is ready.', "open RUSHES and make tonight's reel."],
    ];
    for (const [date, title, body] of plan) {
      if (date > now) {
        await Notifications.scheduleNotificationAsync({
          content: { title, body },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
        });
      }
    }
  }
}
