// RUSHES Gold bought through RevenueCat. The store takes the money and RevenueCat keeps the receipt; whether you have
// Gold is still the server's word (functions/gold-store copies it over), so nothing here unlocks anything.
// A build made before the SDK, or without a key for its platform, has no store: `plans` answers null and the paywall
// says so. EXPO_PUBLIC_REVENUECAT_TEST_KEY (RevenueCat's own pretend store) is for dev builds only: a release build
// must never carry it.
import { NativeModules, Platform } from 'react-native';
import type { PurchasesPackage } from 'react-native-purchases';

import { call } from './supabase';

const key =
  (__DEV__ && process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY) ||
  (Platform.OS === 'ios' ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY : process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY);

let who = '';
/** The SDK, on this account; null when this build has no store. Required late: it throws on load without its native half. */
async function store(uid: string) {
  if (!key || !NativeModules.RNPurchases) return null;
  const Purchases = (require('react-native-purchases') as typeof import('react-native-purchases')).default;
  // Always our own id, never RevenueCat's anonymous one: the server looks a purchase up by it.
  if (!who) Purchases.configure({ apiKey: key, appUserID: uid });
  else if (who !== uid) await Purchases.logIn(uid);
  who = uid;
  return Purchases;
}

export type Plans = { month: PurchasesPackage; year: PurchasesPackage };
/** What is for sale, with the store's own prices in the person's currency; null when nothing is. */
export async function plans(uid: string): Promise<Plans | null> {
  const offer = (await (await store(uid))?.getOfferings())?.current;
  return offer?.monthly && offer.annual ? { month: offer.monthly, year: offer.annual } : null;
}

/** After buying or restoring: the server asks RevenueCat itself, rather than waiting for its webhook. */
const sync = () => call<{ until: string | null }>('gold-store/sync', {});

/** false: they closed the store's sheet. Anything else that goes wrong throws. */
export async function buy(uid: string, pack: PurchasesPackage): Promise<boolean> {
  try {
    await (await store(uid))!.purchasePackage(pack);
  } catch (e) {
    if ((e as { userCancelled?: boolean }).userCancelled) return false;
    throw e;
  }
  // Paid already: a server that can't be reached now hears of it from the webhook.
  await sync().catch(() => {});
  return true;
}

/** Whether there was a live purchase to bring back. */
export async function restore(uid: string): Promise<boolean> {
  await (await store(uid))?.restorePurchases();
  const { until } = await sync();
  return !!until && Date.parse(until) > Date.now();
}

/** The store's own page for changing or cancelling. */
export const manage = async (uid: string) => (await store(uid))?.showManageSubscriptions();
