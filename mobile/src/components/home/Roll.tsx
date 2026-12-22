// Today's camera roll, as a state of Home rather than a screen over it: the three shot cards shrink into a row across
// the top (Shots.tsx moves them, by `t`) and every clip of today comes up from below as a grid. Hold a clip and it
// lifts from where it sits; carry it onto a shot and it settles into the card, and comes up large to be entered for
// that shot (Scrubber.tsx: a video's frame is picked there). A tap does the same, through a question when no shot was
// asked for. Opened from an empty shot's card (or its Swap), a tap on a clip enters it for that shot. A clip that can't
// go in (not from today's contest day, a screenshot) stands dimmed, and a tap on it says why.
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing, measure, useAnimatedRef, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { ClipImage } from '@/components/ClipImage';
import { Button, Press, Text } from '@/components/ui';
import { aimAt } from './still';
import { codeWords, KINDS, type Slot } from '@/data/contest';
import { DEV_TOOLS, useStore } from '@/data/store';
import type { RollItem } from '@/data/types';
import { takenToday } from '@/lib/contest';
import { fail, land, select, tap } from '@/lib/feedback';
import { FIXED_MAX_SCALE, motion, radius, shadow, space, useTheme, videoChrome } from '@/theme';

export const GAP = space.s;
const HOLD_MS = 170; // a finger held this long picks the clip up
const LIFT = 1.06; // how much bigger a clip is in the hand
const SETTLE_MS = 170; // a clip let go: into the shot, or back where it was
const NOTE_MS = 3000; // how long the bar says why a clip can't go in
const OBJECT = motion.object; // on its own: a worklet that reads `motion` copies all of it
export const OPEN = Easing.bezier(0.2, 0.8, 0.2, 1);

export type Zone = { x: number; y: number; w: number; h: number };
/** What is in the hand: a clip, and the shot it came out of (-1: from the grid). */
export type Held = { item: RollItem; from: number };
export type Drag = {
  /** Where the clip was picked up (window points), how far it has been carried, its size in the hand, and whether it shows. */
  ox: SharedValue<number>; oy: SharedValue<number>; ow: SharedValue<number>; oh: SharedValue<number>;
  dx: SharedValue<number>; dy: SharedValue<number>; sc: SharedValue<number>; op: SharedValue<number>;
  /** The shot under the clip, or -1. */
  over: SharedValue<number>;
  live: SharedValue<boolean>;
  zones: SharedValue<Zone[]>;
  lift: (held: Held) => void;
  /** Let go: `to` is the shot it was over, -1 for nowhere, -2 for nothing changes. Acts once the clip has settled. */
  settle: (held: Held, to: number) => void;
};
/** A clip up large, to be entered for a shot. */
export type Entering = { slot: Slot; item: RollItem; motion?: boolean };
export type RollMode = ReturnType<typeof useRoll>;

/** A shot's kind as a name: "Thing", "Place", "Moment". */
export const kindOf = (slot: number) => KINDS[slot].replace(/^an? (.)/, (_, c: string) => c.toUpperCase());

/** Why a clip can't be entered at all, or null. Dev tools let any day's clip try: the server lets a dev account past. */
export const refusal = (item: RollItem) =>
  item.screen ? codeWords('not_a_photo') : !DEV_TOOLS && !takenToday(item.at, Date.now()) ? codeWords('not_today') : null;

type RollProps = {
  /** Today's three. */
  words: readonly string[];
  /** The shot a clip of the grid is in for (-1: none). */
  slotOf: (id: string) => number;
  /** Why a shot takes no photo now (closed, no swaps left, one on its way), or null. */
  why: (slot: number) => string | null;
  /** Where the three shots sit when the roll is open (window points). */
  zones: Zone[];
  /** It opened or closed. */
  onChange?: (open: boolean) => void;
};

/** The camera roll's state for Home, and the clip being entered over it. */
export function useRoll({ words, slotOf, why, zones, onChange }: RollProps) {
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false); // the grid is not built until it is first asked for
  // The shot a tap on a clip goes in for: the one it was opened for, or one tapped since.
  const [picking, setPicking] = useState<number | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const [entering, setEntering] = useState<Entering | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const t = useSharedValue(0); // 0 Home, 1 the camera roll
  const ox = useSharedValue(0), oy = useSharedValue(0), ow = useSharedValue(0), oh = useSharedValue(0);
  const dx = useSharedValue(0), dy = useSharedValue(0), sc = useSharedValue(1), op = useSharedValue(0);
  const over = useSharedValue(-1);
  const live = useSharedValue(false);
  const zs = useSharedValue<Zone[]>(zones);
  const key = zones.map((z) => `${z.x},${z.y},${z.w},${z.h}`).join();
  useEffect(() => zs.set(zones), [key]);
  useEffect(() => () => {
    clearTimeout(noteTimer.current);
    onChange?.(false); // the page went (your reel took its place) with the roll open
  }, []);

  const go = (to: 0 | 1) => t.set(reduced ? to : withTiming(to, { duration: to ? 420 : 340, easing: OPEN }));
  const rise = () => {
    setShown(true);
    setOpen(true);
    onChange?.(true);
    go(1);
  };
  /** The bar says why, for a moment, with the failure haptic. */
  const say = (words: string) => {
    fail();
    clearTimeout(noteTimer.current);
    setNote(words);
    noteTimer.current = setTimeout(() => setNote(null), NOTE_MS);
  };
  const show = (slot: number | null = null) => {
    select();
    setPicking(slot);
    setEntering(null);
    rise();
  };
  const hide = () => {
    setPicking(null);
    setEntering(null);
    setOpen(false);
    onChange?.(false);
    go(0);
  };
  /** The clip comes up large for that shot (opening the roll under it if it was closed: a capture from the camera). */
  const enter = (slot: number, item: RollItem, motion = false) => {
    const no = why(slot) ?? refusal(item);
    if (!open) rise(); // a capture from the camera arrives with the roll closed: its bar says why, if it can't go in
    if (no) return say(no);
    land();
    setPicking(slot);
    setEntering({ slot: slot as Slot, item, motion });
  };
  /** From the clip up large back to the grid. */
  const back = () => setEntering(null);
  const act = (h: Held, to: number) => {
    setHeld(null);
    if (to >= 0) enter(to, h.item);
  };
  const drag: Drag = {
    ox, oy, ow, oh, dx, dy, sc, op, over, live, zones: zs,
    lift: (h) => {
      tap();
      setHeld(h);
    },
    settle: (h, to) => void setTimeout(() => act(h, to), reduced ? 0 : SETTLE_MS),
  };
  /** A tap on a clip in the grid. */
  const choose = (item: RollItem) => {
    if (picking !== null) return enter(picking, item);
    const no = refusal(item);
    if (no) return say(no);
    const takes = words.map((w, i) => ({ w, i })).filter(({ i }) => !why(i));
    if (!takes.length) return say(why(0) ?? codeWords('closed'));
    Alert.alert('Which shot is this?', undefined, [
      ...takes.map(({ w, i }) => ({ text: w, onPress: () => enter(i, item) })),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };
  /** A tap on a shot's card while the roll is open: the next clip goes in for that one (or the clip up large does). */
  const slotTap = (i: number) => {
    const no = why(i);
    if (no) return say(no);
    select();
    if (entering) {
      setPicking(i);
      return setEntering({ ...entering, slot: i as Slot });
    }
    setPicking(picking === i ? null : i);
  };
  return { open, shown, picking, held, entering, note, t, drag, show, hide, enter, back, choose, slotTap, slotOf };
}

/**
 * Makes its child something you can pick up: hold, and it lifts from where it is; it follows the finger; let go over a
 * shot and it goes in. `held.from` at 0 or more: it is the clip in that shot, picked up from the shot's place.
 */
export function Draggable({ held, drag, enabled = true, children }: { held: Held; drag: Drag; enabled?: boolean; children: ReactNode }) {
  const ref = useAnimatedRef<Animated.View>();
  const reduced = useReducedMotion();
  const { ox, oy, ow, oh, dx, dy, sc, op, over, live, zones, lift, settle } = drag;
  const from = held.from;
  const gesture = usePanGesture({
    enabled,
    activateAfterLongPress: HOLD_MS,
    onActivate: () => {
      const z = from >= 0 ? zones.get()[from] : null;
      const m = z ? null : measure(ref);
      if (z) {
        ox.set(z.x); oy.set(z.y); ow.set(z.w); oh.set(z.h);
      } else if (m) {
        ox.set(m.pageX); oy.set(m.pageY); ow.set(m.width); oh.set(m.height);
      } else return;
      dx.set(0); dy.set(0); over.set(-1); op.set(1);
      sc.set(1);
      sc.set(reduced ? LIFT : withSpring(LIFT, OBJECT));
      live.set(true);
      scheduleOnRN(lift, held);
    },
    onUpdate: (e) => {
      if (!live.get()) return;
      dx.set(e.translationX);
      dy.set(e.translationY);
      let hit = -1;
      const zs = zones.get();
      for (let i = 0; i < zs.length; i++) {
        const z = zs[i];
        // Generous below: the finger hides the top of what it carries.
        if (e.absoluteX >= z.x - 4 && e.absoluteX <= z.x + z.w + 4 && e.absoluteY >= z.y - 24 && e.absoluteY <= z.y + z.h + 36) hit = i;
      }
      if (hit !== over.get()) {
        over.set(hit);
        if (hit >= 0) scheduleOnRN(select);
      }
    },
    onDeactivate: (e) => {
      if (!live.get()) return; // a tap, or a hold too short to pick it up
      live.set(false);
      const to = e.canceled ? -2 : over.get() === from ? -2 : over.get(); // back on its own shot: nothing changes
      over.set(-1);
      const z = to >= 0 ? zones.get()[to] : null;
      const ms = reduced ? 0 : SETTLE_MS;
      if (z) { // into the shot
        sc.set(withTiming(z.w / ow.get(), { duration: ms }));
        dx.set(withTiming(z.x + z.w / 2 - (ox.get() + ow.get() / 2), { duration: ms }));
        dy.set(withTiming(z.y + z.h / 2 - (oy.get() + oh.get() / 2), { duration: ms }));
      } else if (from >= 0 && to === -1) { // out of its shot: gone
        op.set(withTiming(0, { duration: ms }));
        sc.set(withTiming(0.8, { duration: ms }));
      } else { // back where it was
        sc.set(withTiming(1, { duration: ms }));
        dx.set(withTiming(0, { duration: ms }));
        dy.set(withTiming(0, { duration: ms }));
      }
      scheduleOnRN(settle, held, to);
    },
  });
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View ref={ref} collapsable={false}>{children}</Animated.View>
    </GestureDetector>
  );
}

/** The clip in the hand. Drawn over the whole page, which sits at the window's top left. */
export function Ghost({ held, drag }: { held: Held | null; drag: Drag }) {
  const { isDark } = useTheme();
  const { ox, oy, ow, oh, dx, dy, sc, op } = drag;
  const style = useAnimatedStyle(() => ({
    width: ow.get(),
    height: oh.get(),
    opacity: op.get(),
    transform: [
      { translateX: ox.get() + dx.get() },
      { translateY: oy.get() + dy.get() },
      { scale: sc.get() },
      { rotate: `${-2.5 * Math.max(0, Math.min(1, (sc.get() - 1) / (LIFT - 1)))}deg` },
    ],
  }));
  if (!held) return null;
  return (
    <Animated.View pointerEvents="none" style={[s.ghost, !isDark && shadow, style]}>
      <View style={s.ghostIn}>
        <ClipImage item={held.item} style={StyleSheet.absoluteFill} />
      </View>
    </Animated.View>
  );
}

/** The grid of today's clips, rising from the bottom of the page to just under the row of shots (`top`). */
export function RollPanel({ mode, today, words, top, height, bottom }: { mode: RollMode; today: RollItem[]; words: readonly string[]; top: number; height: number; bottom: number }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const { roll, me } = useStore();
  const { open, shown, picking, held, note, t, drag } = mode;
  const h = height - top;
  const rise = useAnimatedStyle(() => ({ opacity: Math.min(1, t.get() * 1.6), transform: [{ translateY: (1 - t.get()) * h }] }));
  const clips = shown ? [...today].reverse() : []; // newest first
  const cell = (width - 2 * space.side - 2 * GAP) / 3;
  const seeing = me.savePictures === false || roll.access === 'all' || roll.access === 'limited';
  const hint = note ?? (picking !== null ? `Pick your “${words[picking]}”.` : clips.length ? 'Tap a photo or video for a shot, or drag it onto one.' : 'Today.');
  const film = () => {
    if (picking !== null) {
      aimAt(picking as Slot); // the capture comes back here, up large for this shot
    }
    mode.hide();
    router.navigate('/camera');
  };
  return (
    <Animated.View
      pointerEvents={open ? 'auto' : 'none'}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
      style={[s.panel, { top, height: h, backgroundColor: colors.bg }, rise]}
    >
      <View style={s.bar}>
        <Text
          variant="subhead" color={note ? 'text' : 'textMuted'} numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE}
          accessibilityLiveRegion="polite" style={s.grow}
        >
          {hint}
        </Text>
        <Press onPress={mode.hide} accessibilityLabel="Close today's camera roll" style={s.hit}>
          <SymbolView name="xmark" size={20} weight="semibold" tintColor={colors.text} />
        </Press>
      </View>
      {/* Scrolls only once the clips run past the panel: a short roll stays still, so a drag is a drag. */}
      <ScrollView scrollEnabled={!held} alwaysBounceVertical={false} contentContainerStyle={[s.grid, { paddingBottom: bottom + space.xl }]} showsVerticalScrollIndicator={false}>
        {clips.map((c) => (
          <Cell key={c.id} item={c} w={cell} slot={mode.slotOf(c.id)} out={!!refusal(c)} lifted={held?.item.id === c.id} drag={drag} onPress={() => mode.choose(c)} />
        ))}
        {!clips.length && (
          <View style={s.empty}>
            <Text variant="body" color="textMuted" style={s.centre}>
              {me.savePictures === false ? 'Pictures you take in RUSHES will show up here.'
                : roll.access === 'none' ? "RUSHES can't see your photos."
                : roll.access === 'undetermined' ? `Today's photos and videos show here. They stay on your phone until you enter one${(me.way ?? 'server') === 'server' ? ' or make a reel' : ''}.`
                : 'Nothing from today yet.'}
            </Text>
          </View>
        )}
        <View style={s.more}>
          {roll.access === 'undetermined' ? <Button variant={seeing ? 'quiet' : 'main'} title="Show today's camera roll" onPress={roll.askAccess} />
            : roll.access === 'none' ? <Button variant={seeing ? 'quiet' : 'main'} title={seeing ? 'Allow access to Apple Photos' : 'Open Settings'} onPress={() => Linking.openSettings()} />
            : roll.access === 'limited' ? <Button variant={clips.length ? 'quiet' : 'main'} title="Pick more photos" onPress={roll.pickMore} />
            : null}
          {/* Shooting it now is the other way in: the main button with nothing to pick from, a quiet one under the grid. */}
          {seeing && (picking !== null || !clips.length || me.savePictures === false) && (
            <Button variant={roll.access === 'limited' || (clips.length && roll.access === 'all') ? 'quiet' : 'main'} title={picking !== null ? 'Shoot it now' : me.savePictures === false ? 'Take a picture' : 'Film something'} onPress={film} accessibilityHint="Opens the camera" />
          )}
        </View>
      </ScrollView>
    </Animated.View>
  );
}

type CellProps = { item: RollItem; w: number; slot: number; out: boolean; lifted: boolean; drag: Drag; onPress: () => void };

/** One of today's clips. In for a shot: an orange edge and the shot's kind. One that can't go in stands dimmed. */
function Cell({ item, w, slot, out, lifted, drag, onPress }: CellProps) {
  const { colors } = useTheme();
  const time = new Date(item.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return (
    <Draggable held={{ item, from: -1 }} drag={drag} enabled={!out}>
      <Press
        onPress={onPress}
        accessibilityLabel={`${item.kind === 'video' ? 'video' : 'photo'}, ${time}${slot >= 0 ? `, in for shot ${slot + 1}` : ''}${out ? ', can’t be entered' : ''}`}
        accessibilityHint={out ? undefined : 'Enters it for a shot'}
        style={[s.cell, { width: w, height: w * 1.25, backgroundColor: colors.fill, opacity: lifted ? 0.25 : out ? 0.4 : 1 }, slot >= 0 && { borderColor: colors.accent, borderWidth: 2 }]}
      >
        <ClipImage item={item} style={StyleSheet.absoluteFill} />
        {item.kind === 'video' && (
          <View style={s.video}>
            <SymbolView name="play.fill" size={11} weight="semibold" tintColor={videoChrome.text} />
          </View>
        )}
        {slot >= 0 && (
          <View style={[s.tag, { backgroundColor: colors.accent }]}>
            <Text variant="label" color="onAccent" maxFontSizeMultiplier={1}>{kindOf(slot).toUpperCase()}</Text>
          </View>
        )}
      </Press>
    </Draggable>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  panel: { position: 'absolute', left: 0, right: 0 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 44, paddingLeft: space.side, paddingRight: space.side - 12, marginBottom: space.s },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, paddingHorizontal: space.side },
  cell: { borderRadius: radius.tile, overflow: 'hidden' },
  video: { position: 'absolute', left: space.xs, bottom: space.xs, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  tag: { position: 'absolute', left: 0, top: 0, paddingHorizontal: space.s, paddingVertical: space.xs, borderBottomRightRadius: radius.tile },
  empty: { width: '100%', paddingVertical: space.xxl },
  centre: { textAlign: 'center' },
  more: { width: '100%', gap: space.m, marginTop: space.l },
  ghost: { position: 'absolute', left: 0, top: 0, borderRadius: radius.tile, backgroundColor: videoChrome.surface },
  ghostIn: { flex: 1, borderRadius: radius.tile, overflow: 'hidden', backgroundColor: videoChrome.surface },
});
