// Dev tools (Profile > dev > Background upload): the spike that asks whether iOS's PhotoKit background upload extension
// (extensions/PhotosUpload, built in only with RUSHES_BG_SYNC=1) sends today's new photos and short clips to R2 while
// the app is closed. Opening this page, or coming back to it, tops up the extension's upload slots (POST
// /media/inbox-slots); the ledger shows when each item was taken, when the extension handed it to PhotoKit, and when R2
// got it (R2's own clock). Nothing here is bound to the inbox or used by a make: the worker deletes those uploads
// once their slot runs out, 7 days after it was made.
import { Redirect, Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { Button, Text } from '@/components/ui';
import { DEV_TOOLS, useStore } from '@/data/store';
import { call } from '@/lib/supabase';
import { space, useTheme } from '@/theme';
import Photos from '../../modules/photos';

type Slot = { id: string; url: string; until: number };
type Sent = { kind: string; taken: number; sent: number; state: string; uploaded?: number; done?: number; error?: string };

const WHY: Record<string, string> = { none: 'This build has no upload extension.', ios: 'It needs iOS 27.', access: 'It needs Full Access to Photos.' };
const parse = <T,>(json: string | null, empty: T): T => {
  try {
    return json ? (JSON.parse(json) as T) : empty;
  } catch {
    return empty;
  }
};
const at = (s?: number) =>
  s ? new Date(s * 1000).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '–';
const after = (from: number, to?: number) => (to ? ` (+${Math.round((to - from) / 60)} min)` : '');

// A link (rushes://background-upload) reaches it in any build: outside dev tools it goes Home.
export default function BackgroundUpload() {
  return DEV_TOOLS ? <Spike /> : <Redirect href="/" />;
}

function Spike() {
  const { colors } = useTheme();
  const { me, setMe } = useStore();
  const [status, setStatus] = useState(() => Photos.syncStatus?.() ?? null);
  const [note, setNote] = useState('');
  const best = (me.way ?? 'server') === 'server'; // it sends photos: never in words only or on phone (the store turns it off there)

  // Keeps the unspent, unexpired slots and adds the server's new ones (it tops each person up to settings.inbox_slots).
  const refill = useCallback(async () => {
    const was = Photos.syncStatus?.();
    if (!was || !best) return;
    try {
      const got = await call<{ slots: { id: string; url: string; until: string }[] }>('media/inbox-slots', {});
      const used = new Set(parse<string[]>(was.used, []));
      const keep = parse<Slot[]>(was.slots, []).filter((s) => !used.has(s.id) && s.until > Date.now() / 1000);
      const fresh = got.slots.map((s) => ({ id: s.id, url: s.url, until: Date.parse(s.until) / 1000 }));
      Photos.syncSlots(JSON.stringify([...keep, ...fresh]));
      setNote(`${fresh.length} new from the server`);
    } catch (e) {
      setNote(`none new: ${(e as Error).message}`);
    }
    setStatus(Photos.syncStatus());
  }, [best]);

  useEffect(() => {
    refill();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && refill());
    return () => sub.remove();
  }, [refill]);

  const flip = async (on: boolean, cellular: boolean) => {
    if (on && !best) return Alert.alert("It didn't switch", "Your reels are made on your phone: no photo is sent. Pick our server in Profile, Where it's made.");
    // The server hands out slots only to someone who said yes to send as you go (profile_private.prepare_at).
    if (on && !me.prepareAt) await setMe({ prepareAt: new Date().toISOString() });
    const why = Photos.syncSet(on, cellular);
    if (why) Alert.alert("It didn't switch", WHY[why] ?? why);
    await refill();
  };

  const slots = parse<Slot[]>(status?.slots ?? null, []);
  const used = new Set(parse<string[]>(status?.used ?? null, []));
  const free = slots.filter((s) => !used.has(s.id) && s.until > Date.now() / 1000 + 6 * 3600).length; // as the extension counts
  const ledger = Object.entries(parse<Record<string, Sent>>(status?.ledger ?? null, {})).sort(([, a], [, b]) => b.taken - a.taken);
  const log = parse<string[]>(status?.log ?? null, []).reverse();

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.bg }} contentContainerStyle={s.page}>
      <Stack.Screen options={{ headerShown: true, title: 'Background upload' }} />
      {!status ? (
        <Text color="textMuted">This build has no upload extension: prebuild with RUSHES_BG_SYNC=1 (mobile/plugins/with-photos-upload.js).</Text>
      ) : (
        <>
          <View style={s.row}>
            <Text style={s.grow}>Send new photos in the background</Text>
            <Switch value={status.on} onValueChange={(on) => flip(on, status.cellular)} accessibilityLabel="Send new photos in the background" />
          </View>
          <View style={s.row}>
            <Text style={s.grow}>Also on cellular</Text>
            <Switch value={status.cellular} disabled={!status.on} onValueChange={(c) => flip(true, c)} accessibilityLabel="Also on cellular" />
          </View>
          <Text variant="caption" color="textMuted">
            PhotoKit {status.enabled ? 'calls' : 'does not call'} the extension. Slots: {free} free of {slots.length} held ({note || 'asking…'}).
          </Text>
          <Button variant="quiet" title="Refresh" onPress={refill} />

          <Text variant="caption" color="textMuted">ledger: taken, handed to PhotoKit, in R2</Text>
          {ledger.length ? ledger.map(([id, it]) => (
            <Text key={id} variant="caption" style={s.mono}>
              {it.kind} {at(it.taken)} · {at(it.sent)}{after(it.taken, it.sent)} · {it.uploaded ? at(it.uploaded) : it.done ? `seen ${at(it.done)}` : '–'}
              {after(it.taken, it.uploaded ?? it.done)} · {it.state}{it.error ? ` ${it.error}` : ''}
            </Text>
          )) : <Text variant="caption" color="textMuted">nothing sent yet</Text>}

          <Text variant="caption" color="textMuted">log, newest first</Text>
          {log.length ? log.map((line, i) => (
            <Text key={i} variant="caption" style={s.mono}>{line}</Text>
          )) : <Text variant="caption" color="textMuted">iOS has not run the extension yet</Text>}
        </>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: space.side, gap: space.m },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  grow: { flex: 1 },
  mono: { fontVariant: ['tabular-nums'] },
});
