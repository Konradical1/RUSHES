// Today's camera roll, over the whole of Home: the three shots across the top, every clip of today under them. Hold a
// clip and drag it onto a shot to say it is that one; drag one out of a shot to say it is not. A tap does the same
// through a question, for anyone who never finds the drag. Opened from a shot's card (`slot`), a tap on a clip puts it
// straight in that shot and goes back.
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { ClipImage } from '@/components/ClipImage';
import { Caps, Grain } from '@/components/film';
import { BigWords, Button, Press, Text } from '@/components/ui';
import { filmFor, useShots } from '@/data/shots';
import { useStore } from '@/data/store';
import type { RollItem } from '@/data/types';
import { land, select, tap } from '@/lib/feedback';
import type { Shot } from '@/lib/shots';
import { FIXED_MAX_SCALE, motion, radius, space, useTheme, videoChrome } from '@/theme';

const GAP = space.s;
const HOLD_MS = 220; // a finger held this long picks the clip up
const GHOST = { w: 84, h: 112 };
const OBJECT = motion.object; // on its own: a worklet that reads `motion` copies all of it
type Zone = { x: number; y: number; w: number; h: number };
/** What is in the hand: a clip, and the slot it came out of (-1: from the grid). */
type Held = { item: RollItem; from: number };
type Drag = {
  x: SharedValue<number>; y: SharedValue<number>; over: SharedValue<number>; zones: SharedValue<Zone[]>;
  /** Where a slot is on the screen. */
  setZone: (i: number, z: Zone) => void;
  lift: (held: Held) => void; drop: (held: Held, over: number) => void;
};

export default function Roll() {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { roll } = useStore();
  const shots = useShots();
  const params = useLocalSearchParams<{ slot?: string }>();
  const asked = params.slot != null && /^[012]$/.test(params.slot) ? Number(params.slot) : null;
  // The shot a tap on a clip fills: the one this screen was opened for, or an empty one you tapped here.
  const [picking, setPicking] = useState<number | null>(asked);
  const [held, setHeld] = useState<Held | null>(null);
  const three = shots.three?.shots;
  const clips = [...shots.today].reverse(); // newest first
  const inSlot = (id: string) => shots.clips.findIndex((c) => c?.id === id);

  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const over = useSharedValue(-1);
  const zones = useSharedValue<Zone[]>([]);
  // Kept here too: three slots measured in the same moment would each read the shared list before the others' writes landed.
  const zoneList = useRef<Zone[]>([]);
  const up = useSharedValue(0); // 0 to 1: the clip in the hand, lifted
  const drag: Drag = {
    x, y, over, zones,
    setZone: (i, z) => {
      zoneList.current[i] = z;
      zones.set([...zoneList.current]);
    },
    lift: (h) => {
      tap();
      setHeld(h);
      up.set(reduced ? 1 : withSpring(1, OBJECT));
    },
    drop: (h, to) => {
      up.set(0);
      setHeld(null);
      if (to >= 0) {
        land();
        shots.put(to, h.item.id);
        if (picking === to) setPicking(null);
      } else if (h.from >= 0 && to === -1) {
        select();
        shots.take(h.from); // let go anywhere else: it is not that shot
      }
    },
  };
  const ghost = useAnimatedStyle(() => ({
    opacity: up.get(),
    transform: [{ translateX: x.get() - GHOST.w / 2 }, { translateY: y.get() - GHOST.h * 0.8 }, { rotate: '-5deg' }, { scale: 0.8 + 0.3 * up.get() }],
  }));

  const choose = (item: RollItem) => {
    if (!three) return;
    if (picking !== null) {
      land();
      shots.put(picking, item.id);
      if (asked !== null) return router.back();
      return setPicking(null);
    }
    const at = inSlot(item.id);
    Alert.alert('Which shot is this?', undefined, [
      ...three.map((sh, i) => ({
        text: i === at ? `${sh.words} (now)` : sh.words,
        onPress: () => {
          if (i === at) return;
          land();
          shots.put(i, item.id);
        },
      })),
      ...(at >= 0 ? [{ text: 'None of them', style: 'destructive' as const, onPress: () => shots.take(at) }] : []),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };
  const slotTap = (i: number) => {
    if (!shots.clips[i]) return setPicking(picking === i ? null : i);
    Alert.alert(`Not “${three?.[i].words}”?`, 'The clip stays in your day. Only the shot is emptied.', [
      { text: 'Take it out', style: 'destructive', onPress: () => shots.take(i) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const cell = (width - 2 * space.side - 2 * GAP) / 3;
  const seeing = roll.access === 'all' || roll.access === 'limited';
  const hint =
    picking !== null && three ? `tap the clip that is “${three[picking].words}”.`
    : clips.length ? 'hold a clip and drag it onto a shot.'
    : '';

  return (
    <View style={[s.screen, { backgroundColor: colors.bg, paddingTop: insets.top }]}>
      <View style={s.top}>
        <BigWords words={['today.']} variant="displaySmall" />
        <Press onPress={() => router.back()} accessibilityLabel="Close" style={s.hit}>
          <SymbolView name="xmark" size={20} weight="bold" tintColor={colors.text} />
        </Press>
      </View>
      {three && (
        <View style={s.slots}>
          {three.map((sh, i) => (
            <Slot key={i} index={i} shot={sh} clip={shots.clips[i]} w={cell} picking={picking === i} drag={drag} onPress={() => slotTap(i)} />
          ))}
        </View>
      )}
      <Text variant="subhead" color="textMuted" numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.hint}>{hint}</Text>
      <ScrollView scrollEnabled={!held} contentContainerStyle={[s.grid, { paddingBottom: insets.bottom + space.xl }]} showsVerticalScrollIndicator={false}>
        {clips.map((c) => (
          <Cell key={c.id} item={c} w={cell} slot={inSlot(c.id)} lifted={held?.item.id === c.id} drag={drag} onPress={() => choose(c)} />
        ))}
        {!clips.length && (
          <View style={s.empty}>
            <Text variant="body" color="textMuted" style={s.centre}>
              {roll.access === 'none' ? "RUSHES can't see your photos."
                : roll.access === 'undetermined' ? "today's photos and videos show here. they stay on your phone until you make a reel."
                : 'nothing from today yet.'}
            </Text>
          </View>
        )}
        <View style={s.more}>
          {roll.access === 'undetermined' ? <Button title="Show today's camera roll" onPress={roll.askAccess} />
            : roll.access === 'none' ? <Button title="Open Settings" onPress={() => Linking.openSettings()} />
            : roll.access === 'limited' ? <Button title="Pick more photos" onPress={roll.pickMore} />
            : null}
          {seeing && !clips.length && (
            <Button
              title="Film something"
              onPress={() => {
                if (picking !== null) filmFor(picking);
                router.back();
                router.navigate('/camera');
              }}
            />
          )}
        </View>
      </ScrollView>
      {held && (
        <Animated.View pointerEvents="none" style={[s.ghost, ghost]}>
          <ClipImage item={held.item} style={StyleSheet.absoluteFill} />
        </Animated.View>
      )}
      <Grain />
    </View>
  );
}

/** Holding picks a clip up; it follows the finger; letting go over a shot drops it there. */
function useDrag(held: Held, drag: Drag) {
  const { x, y, over, zones, lift, drop } = drag;
  return usePanGesture({
    activateAfterLongPress: HOLD_MS,
    onActivate: (e) => {
      x.set(e.absoluteX);
      y.set(e.absoluteY);
      over.set(-1);
      scheduleOnRN(lift, held);
    },
    onUpdate: (e) => {
      x.set(e.absoluteX);
      y.set(e.absoluteY);
      let hit = -1;
      const zs = zones.get();
      for (let i = 0; i < zs.length; i++) {
        const z = zs[i];
        if (z && e.absoluteX >= z.x && e.absoluteX <= z.x + z.w && e.absoluteY >= z.y - 20 && e.absoluteY <= z.y + z.h + 20) hit = i;
      }
      if (hit !== over.get()) {
        over.set(hit);
        if (hit >= 0) scheduleOnRN(select);
      }
    },
    onDeactivate: (e) => {
      const to = e.canceled ? -2 : over.get(); // cancelled: nothing changes
      over.set(-1);
      scheduleOnRN(drop, held, to);
    },
  });
}

type SlotProps = { index: number; shot: Shot; clip: RollItem | null; w: number; picking: boolean; drag: Drag; onPress: () => void };

/** One shot across the top: your clip, or its words. It lights when a clip is over it. A clip in it can be dragged out. */
function Slot({ index, shot, clip, w, picking, drag, onPress }: SlotProps) {
  const { colors } = useTheme();
  const box = useRef<ComponentRef<typeof View>>(null);
  const measure = () =>
    box.current?.measureInWindow((x, y, width, height) => drag.setZone(index, { x, y, w: width, h: height }));
  useEffect(() => {
    const t = setTimeout(measure, 500); // once the screen has slid in: it is measured where it rests
    return () => clearTimeout(t);
  }, [w]);
  const lit = useAnimatedStyle(() => ({ opacity: drag.over.get() === index ? 1 : 0 }));
  const inner = (
    <View ref={box} onLayout={measure} style={[s.slot, { width: w, height: w * 1.25, borderColor: picking ? colors.accent : 'transparent' }]}>
      {clip ? (
        <ClipImage item={clip} style={StyleSheet.absoluteFill} />
      ) : (
        <Text variant="caption" numberOfLines={4} maxFontSizeMultiplier={1.2} style={s.slotWords}>{shot.words}</Text>
      )}
      {clip && (
        <View style={s.check}>
          <SymbolView name="checkmark.circle.fill" size={18} tintColor={videoChrome.accent} />
        </View>
      )}
      <Animated.View pointerEvents="none" style={[s.slotLit, { borderColor: colors.accent }, lit]} />
    </View>
  );
  return (
    <Press onPress={onPress} accessibilityLabel={`Shot ${index + 1}: ${shot.words}, ${clip ? 'done' : 'not yet'}`} accessibilityHint={clip ? 'Takes the clip out' : 'Then tap the clip that is it'}>
      {clip ? <Draggable held={{ item: clip, from: index }} drag={drag}>{inner}</Draggable> : inner}
      {/* Always there, so the clips under it do not jump when a shot is filled. */}
      <Caps size={15} color="textMuted" numberOfLines={1} maxFontSizeMultiplier={1} style={[s.slotName, { width: w, opacity: clip ? 1 : 0 }]}>{shot.words}</Caps>
    </Press>
  );
}

function Draggable({ held, drag, children }: { held: Held; drag: Drag; children: ReactNode }) {
  const gesture = useDrag(held, drag);
  return <GestureDetector gesture={gesture}>{children}</GestureDetector>;
}

type CellProps = { item: RollItem; w: number; slot: number; lifted: boolean; drag: Drag; onPress: () => void };

/** One of today's clips. In a shot: an orange edge and the shot's number. */
function Cell({ item, w, slot, lifted, drag, onPress }: CellProps) {
  const { colors } = useTheme();
  const time = new Date(item.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return (
    <Draggable held={{ item, from: -1 }} drag={drag}>
      <View>
        <Press
          onPress={onPress}
          accessibilityLabel={`${item.kind === 'video' ? 'video' : 'photo'}, ${time}${slot >= 0 ? `, shot ${slot + 1}` : ''}`}
          accessibilityHint="Says which shot it is"
          style={[s.cell, { width: w, height: w * 1.25, opacity: lifted ? 0.35 : 1 }, slot >= 0 && { borderColor: colors.accent, borderWidth: 2 }]}
        >
          <ClipImage item={item} style={StyleSheet.absoluteFill} />
          {item.kind === 'video' && (
            <View style={s.video}>
              <SymbolView name="play.fill" size={11} tintColor={videoChrome.text} />
            </View>
          )}
          {slot >= 0 && (
            <View style={[s.tag, { backgroundColor: colors.accent }]}>
              <Caps size={15} color="onAccent" maxFontSizeMultiplier={1}>{`shot ${slot + 1}`}</Caps>
            </View>
          )}
        </Press>
      </View>
    </Draggable>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 56, paddingHorizontal: space.side },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  slots: { flexDirection: 'row', gap: GAP, paddingHorizontal: space.side, marginTop: space.xs },
  slot: { borderRadius: radius.card, overflow: 'hidden', backgroundColor: videoChrome.surface, borderWidth: 2, justifyContent: 'flex-end' },
  slotWords: { color: videoChrome.text, padding: space.s, fontWeight: '700' },
  slotLit: { ...StyleSheet.absoluteFill, borderRadius: radius.card - 2, borderWidth: 3, backgroundColor: 'rgba(255,106,19,0.18)' },
  slotName: { marginTop: space.s },
  check: { position: 'absolute', top: space.xs, right: space.xs },
  hint: { paddingHorizontal: space.side, marginTop: space.m, marginBottom: space.m, minHeight: 20 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, paddingHorizontal: space.side },
  cell: { borderRadius: radius.poster, overflow: 'hidden', backgroundColor: videoChrome.surface },
  video: { position: 'absolute', left: space.xs, bottom: space.xs, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  tag: { position: 'absolute', left: 0, top: 0, paddingHorizontal: space.s, paddingTop: 3, paddingBottom: 5, borderBottomRightRadius: radius.poster },
  empty: { width: '100%', paddingVertical: space.xxl },
  centre: { textAlign: 'center' },
  more: { width: '100%', gap: space.m, marginTop: space.l },
  ghost: {
    position: 'absolute', left: 0, top: 0, width: GHOST.w, height: GHOST.h, borderRadius: radius.poster, overflow: 'hidden',
    backgroundColor: videoChrome.surface, shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 12, shadowOffset: { width: 0, height: 8 },
  },
});
