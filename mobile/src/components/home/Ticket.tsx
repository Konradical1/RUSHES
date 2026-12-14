// The share card: one scored shot as a ticket, made into a 1080 x 1920 picture for Stories and handed to the share
// sheet. The photo, the shot's words, the score and place, and on the stub "Find me @username" (a friend who joins
// enters that name as their invite code, 20261214000000_invite_by_name.sql). Drawn off screen, only while sharing.
//
// The numbers here are the picture's own: a fixed 360 x 640 canvas saved at three times the size, not a screen, so
// they are not theme sizes and never scale with the phone's text size.
import { Image } from 'expo-image';
import * as Sharing from 'expo-sharing';
import { useState, type Ref } from 'react';
import { Alert, PixelRatio, StyleSheet, Text, View, type HostInstance } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import type { Entry } from '@/data/contest';
import { dark, edge, fonts, light } from '@/theme';
import { placeOf } from './Shots';

export type TicketOf = { entry: Entry; kind: string; words: string; day: string; name: string };

const W = 360;
const H = 640;
const NOTCH = 20;
const DASHES = 26;
/** A name this long steps down a size, so the longest (20 letters) still fits beside "Admit one." */
const LONG_NAME = 12;

/** "2026-12-13" as "DEC 13". */
const dateOf = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();

function Ticket({ entry, kind, words, day, name, ref, onLoad, onError }: TicketOf & { ref: Ref<HostInstance>; onLoad: () => void; onError: () => void }) {
  // The place is printed for the top half only: "TOP 91%" is nothing to post.
  const upper = !!entry.rank && (entry.rank < 10 || !entry.entrants || entry.rank / entry.entrants <= 0.5);
  const place = upper ? placeOf(entry.rank, entry.entrants) : null;
  return (
    <View ref={ref} collapsable={false} style={s.story}>
      <View style={s.mark}>
        <Text allowFontScaling={false} style={s.rushes}>RUSHES</Text>
        <View style={s.dot} />
      </View>
      <View style={s.ticket}>
        {/* The same cache key as the card on Home, so the photo is there at once. */}
        <Image source={{ uri: entry.uri ?? undefined, cacheKey: entry.uri?.startsWith('http') ? `entry-${entry.id}` : undefined }} style={s.pic} contentFit="cover" onLoad={onLoad} onError={onError} />
        <View style={s.mid}>
          <View style={s.grow}>
            <Text allowFontScaling={false} style={s.caps}>{`${kind.toUpperCase()} · ${dateOf(day)}`}</Text>
            <Text allowFontScaling={false} numberOfLines={3} style={s.words}>{words}</Text>
          </View>
          <View style={s.score}>
            <Text allowFontScaling={false} style={[s.num, entry.score > 999 && s.numFour]}>{entry.score.toLocaleString('en-US')}</Text>
            {place && <Text allowFontScaling={false} style={s.place}>{place.shown.startsWith('#') ? `${place.shown} TODAY` : place.shown}</Text>}
          </View>
        </View>
        <View style={s.tear}>
          {Array.from({ length: DASHES }, (_, i) => <View key={i} style={s.dash} />)}
          <View style={[s.notch, s.notchLeft]} />
          <View style={[s.notch, s.notchRight]} />
        </View>
        <View style={s.stub}>
          <View style={s.grow}>
            <Text allowFontScaling={false} style={s.caps}>FIND ME</Text>
            <Text allowFontScaling={false} numberOfLines={1} style={[s.name, name.length > LONG_NAME && s.nameLong]}>{`@${name}`}</Text>
          </View>
          <Text allowFontScaling={false} style={s.admit}>{'Admit one.\n'}<Text style={s.site}>rushes.day</Text></Text>
        </View>
      </View>
      <Text allowFontScaling={false} style={s.under}>Three photos a day. Everyone gets a score.</Text>
    </View>
  );
}

/** `share(of)` makes the picture and opens the share sheet; `sheet` goes anywhere in the screen (it is off screen). */
export function useTicket() {
  const [of, setOf] = useState<TicketOf | null>(null);
  const [view, setView] = useState<HostInstance | null>(null);
  const failed = () => {
    setOf(null);
    Alert.alert("Couldn't make the card", 'Check your connection and try again.');
  };
  // Once the photo is in: a frame for it to be drawn, then the picture.
  const shoot = () =>
    requestAnimationFrame(async () => {
      try {
        // 1080 x 1920 on any phone: the size is asked for in points, and saved at the screen's own scale.
        const uri = await captureRef(view, { format: 'jpg', quality: 0.92, width: (W * 3) / PixelRatio.get(), height: (H * 3) / PixelRatio.get() });
        setOf(null);
        // ponytail: the plain share sheet (Instagram, Snapchat, Messages, Save Image). Straight into the Stories
        // composer needs a Facebook app id and the pasteboard; add it if people ask.
        await Sharing.shareAsync(uri, { mimeType: 'image/jpeg', UTI: 'public.jpeg' });
      } catch {
        failed();
      }
    });
  return {
    share: (next: TicketOf) => setOf((now) => now ?? next), // a second tap while one is being made does nothing
    sheet: of && (
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.off}>
        <Ticket {...of} ref={setView} onLoad={shoot} onError={failed} />
      </View>
    ),
  };
}

const cream = dark.text;
const ink = dark.bg;
const grey = light.textMuted;
const s = StyleSheet.create({
  off: { position: 'absolute', left: -W * 2, top: 0 },
  story: { width: W, height: H, backgroundColor: ink, alignItems: 'center' },
  // Clear of the Stories header (the top 250 px of 1920).
  mark: { marginTop: 86, flexDirection: 'row', alignItems: 'center', gap: 5 },
  rushes: { fontFamily: fonts.display, fontSize: 22, lineHeight: 30, color: dark.accent },
  dot: { width: 13, height: 13, borderRadius: 7, backgroundColor: dark.accent },
  ticket: { marginTop: 18, width: W - 60, backgroundColor: cream, borderRadius: 16 },
  pic: { height: 213, margin: 9, marginBottom: 0, borderRadius: 9, backgroundColor: edge.ink },
  mid: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 17, paddingTop: 13, paddingBottom: 14 },
  grow: { flex: 1, minWidth: 0 },
  caps: { fontFamily: fonts.strong, fontSize: 9, lineHeight: 12, letterSpacing: 0.7, color: grey },
  words: { fontFamily: fonts.title, fontSize: 19, lineHeight: 21, letterSpacing: -0.4, color: ink, marginTop: 2 },
  score: { alignItems: 'flex-end' },
  // Nunito needs a line 1.37 times its size or the digits' tops are cut; the margin takes the extra height back.
  num: { fontFamily: fonts.display, fontSize: 56, lineHeight: 78, marginTop: -20, color: ink, fontVariant: ['tabular-nums'] },
  numFour: { fontSize: 42, lineHeight: 58, marginTop: -12 },
  place: { fontFamily: fonts.title, fontSize: 10, lineHeight: 13, letterSpacing: 0.8, color: light.accentText, marginTop: -7 },
  tear: { marginHorizontal: 10, height: 2, flexDirection: 'row', justifyContent: 'space-between' },
  dash: { width: 6, height: 2, backgroundColor: edge.ink },
  // Half in, half out of the ticket's edge, in the page's ink: the bite out of each side.
  notch: { position: 'absolute', top: 1 - NOTCH / 2, width: NOTCH, height: NOTCH, borderRadius: NOTCH / 2, backgroundColor: ink },
  notchLeft: { left: -10 - NOTCH / 2 },
  notchRight: { right: -10 - NOTCH / 2 },
  stub: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 17, paddingTop: 13, paddingBottom: 15 },
  name: { fontFamily: fonts.title, fontSize: 25, lineHeight: 30, letterSpacing: -0.5, color: ink },
  nameLong: { fontSize: 17, lineHeight: 28 },
  admit: { fontFamily: fonts.strong, fontSize: 10, lineHeight: 13, color: ink, textAlign: 'right', marginBottom: 4 },
  site: { fontFamily: fonts.title, color: light.accentText },
  // Above the Stories reply bar (the bottom 250 px).
  under: { marginTop: 16, fontFamily: fonts.label, fontSize: 11, lineHeight: 15, color: dark.textMuted },
});
