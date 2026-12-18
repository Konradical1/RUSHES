import * as Notifications from 'expo-notifications';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Linking, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, LayoutAnimationConfig, useReducedMotion, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glow, Grain } from '@/components/film';
import { READY_DOT, type Act } from '@/components/making/rig';
import { Stage, STAGE } from '@/components/making/Stage';
import { SymbolView } from '@/components/Symbol';
import { BigWords, Button, Press, Text } from '@/components/ui';
import { useStore } from '@/data/store';
import { leave, useMaking, watchReel } from '@/lib/making';
import { askNotifications } from '@/lib/notify';
import { keepOpen } from '@/lib/pace';
import { FIXED_MAX_SCALE, motion, OnVideo, radius, space, useTheme, velvet } from '@/theme';

/**
 * Making your reel: the dot and the wink act out each step on a stage of their own, and the big words under them say
 * which step it is, over light that drifts slowly behind. Opens from the style pick (playing the hand-off from Home's
 * countdown when it came from there: param handoff '1') or from Home part-way through. Down leaves it making in the
 * background; "Play while you wait" opens a game; once ready, Watch it (or the dot, now a play button) plays the reel
 * full screen with sound.
 */
/** Dark whatever the system scheme: the theme is read inside OnVideo. */
export default function MakingScreen() {
  return (
    <OnVideo>
      <Making />
    </OnVideo>
  );
}

function Making() {
  const m = useMaking();
  const { job, error, clearError } = useStore();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  // The hand-off plays only where Home's countdown was on screen a moment ago, for a make that has only just started.
  const fresh = useLocalSearchParams<{ handoff?: string }>().handoff === '1' && m.fresh;
  const [box, setBox] = useState<{ y: number; width: number; height: number } | null>(null);
  const [act, setAct] = useState<Act>(() => (fresh ? 'handoff' : m.scene));
  const gone = useRef(false); // on the way out
  const reached = useRef(m.step); // the last step before a failure, for the rail

  const handoff = act === 'handoff';
  const words = handoff ? 'making your reel.' : m.words;
  const step = handoff ? 0 : m.ready ? m.of + 1 : m.failed ? reached.current : m.step;
  // You can leave now (the uploads and the server go on without the app): if no notification can say it's ready, offer one.
  // Never for a reel made on the phone (it stops when the app is left), nor while the clips need the app (keepOpen).
  const sending = keepOpen(job, Platform.OS === 'android');
  const canLeave = !m.ready && !m.failed && !!job && !job.local && !sending;
  const notify = useNotifyOffer(canLeave && focused);

  useEffect(() => {
    if (!m.failed && !m.ready) reached.current = m.step;
  }, [m.step, m.failed, m.ready]);

  // The failure is said here, so the store's one banner does not say it again on Home or the camera.
  useEffect(() => {
    if (m.failed && focused && error && error === job?.error) clearError();
  }, [m.failed, focused, error]);

  // One way out, however fast the buttons are pressed: a second back would pop the screen under this one too. A
  // finished make is done with on the way (leave() does nothing while it is still being made).
  const out = (go: () => void) => {
    if (gone.current) return;
    gone.current = true;
    leave();
    go();
  };

  // Nothing being made (opened late, or the make was already left): straight back. Only while on top: under the
  // game, the game's own Watch it has left the make and is already taking everything back to Home.
  useEffect(() => {
    if (!m.active && focused) out(() => router.back());
  }, [m.active, focused]);
  // However this screen goes (a swipe too).
  useEffect(() => () => leave(), []);

  // Each new step, said for VoiceOver: the stage itself is a picture. Under the game too, whose step row says nothing
  // until the end; the end it says itself, so not twice.
  const said = useRef(false);
  useEffect(() => {
    if (said.current && (focused || !(m.ready || m.failed))) AccessibilityInfo.announceForAccessibility(words);
    said.current = true;
  }, [handoff ? 'handoff' : m.scene]);

  const done = (to: 'home' | 'style' | 'watch') =>
    out(() =>
      to === 'style' ? router.replace({ pathname: '/style', params: { kind: job?.kind === 'remake' ? 'remake' : 'daily' } })
      : to === 'watch' ? watchReel(m.reelId)
      : router.dismissTo('/'));
  const down = () => out(() => router.back());

  // The stage fills the room between the down button and the words, as wide as the page's margins allow.
  const k = box ? Math.min((width - 2 * space.side) / STAGE.w, box.height / STAGE.h) : 0;
  const glow = 1.75 * STAGE.w * k;

  return (
    <>
      <View style={[s.page, { backgroundColor: colors.bg }]}>
        {/* Centred on the stage, breathing; brighter once the reel is ready, gone if it failed. Two more drift slowly round the edges. */}
        {box && (
          <Animated.View entering={reduced ? undefined : FadeIn.duration(1600)} pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Animated.View style={[StyleSheet.absoluteFill, fadeAll, { opacity: m.failed ? 0 : 1, transitionDuration: reduced ? 0 : 600 }]}>
              <Animated.View
                style={[fade, { left: (width - glow) / 2, top: box.y + box.height / 2 - glow / 2, opacity: m.ready ? 0.55 : 0.3, transitionDuration: reduced ? 0 : 600 }]}
              >
                <Animated.View style={!reduced && [drift(DRIFT[0], 9000), { animationPlayState: focused ? 'running' : 'paused' }]}>
                  <Glow size={glow} keep />
                </Animated.View>
              </Animated.View>
              <Animated.View style={[s.abs, { left: -0.45 * glow, top: box.y - 0.55 * glow, opacity: 0.22 }, !reduced && drift(DRIFT[1], 23000), { animationPlayState: focused ? 'running' : 'paused' }]}>
                <Glow size={1.2 * glow} color={velvet} keep />
              </Animated.View>
              <Animated.View style={[s.abs, { left: width - 0.6 * glow, top: box.y + box.height - 0.35 * glow, opacity: 0.18 }, !reduced && drift(DRIFT[2], 29000), { animationPlayState: focused ? 'running' : 'paused' }]}>
                <Glow size={glow} color={colors.bulb} keep />
              </Animated.View>
            </Animated.View>
          </Animated.View>
        )}
        <View style={[s.top, { paddingTop: insets.top + space.xs }]}>
          <Press
            onPress={down}
            accessibilityLabel={m.ready || m.failed ? 'Back to Home' : 'Keep making it in the background'}
            accessibilityHint={
              m.ready || m.failed ? undefined
              : job?.local ? 'Goes back to Home. Keep RUSHES open until your reel is made'
              : sending ? 'Goes back to Home. Keep RUSHES open until your clips are sent'
              : 'Your reel keeps being made while you do something else'
            }
            style={[s.down, { backgroundColor: `${colors.text}14` }]}
          >
            <SymbolView name="chevron.down" size={18} weight="semibold" tintColor={colors.text} />
          </Press>
        </View>
        <View style={s.grow} onLayout={(e) => setBox(e.nativeEvent.layout)}>
          {box && k > 0 && (
            <View style={[s.stage, { left: (box.width - STAGE.w * k) / 2, top: (box.height - STAGE.h * k) / 2 }]}>
              <Stage k={k} scene={m.scene} fresh={fresh} total={m.total} focused={focused} onAct={setAct} />
              {/* Once ready, the dot is a play button. */}
              {m.ready && (
                <Press
                  onPress={() => done('watch')}
                  accessibilityLabel="Play your reel"
                  style={[s.abs, { left: (READY_DOT.x - READY_DOT.d / 2) * k, top: (READY_DOT.y - READY_DOT.d / 2) * k, width: READY_DOT.d * k, height: READY_DOT.d * k, borderRadius: (READY_DOT.d / 2) * k }]}
                />
              )}
            </View>
          )}
        </View>
        <View style={[s.foot, { paddingBottom: insets.bottom + space.s }]}>
          {/* Not during the hand-off: the countdown folding into the logo is the whole first moment. */}
          <Animated.View
            accessibilityElementsHidden={handoff}
            importantForAccessibility={handoff ? 'no-hide-descendants' : 'auto'}
            style={[fadeAll, { opacity: handoff ? 0 : 1, transitionDuration: reduced ? 0 : motion.swapMs }]}
          >
            <Rail step={step} of={m.of} breathe={!m.failed && !reduced && focused} />
          </Animated.View>
          <Words text={words} />
          <View style={s.tail}>
            <LayoutAnimationConfig skipEntering>
              {m.ready ? (
                <Animated.View key="ready" entering={rise} style={s.end}>
                  <Button title="Watch it" onPress={() => done('watch')} accessibilityHint="Plays your reel" />
                </Animated.View>
              ) : m.failed ? (
                <Animated.View key="failed" entering={rise} style={s.end}>
                  {job?.noRetry ? (
                    <Button title="Back to Home" onPress={() => done('home')} />
                  ) : (
                    <>
                      <Button title="Try again" onPress={() => done('style')} accessibilityHint="Pick a style and make it again" />
                      <Button variant="quiet" title="Back to Home" onPress={() => done('home')} />
                    </>
                  )}
                </Animated.View>
              ) : (
                <View key="making" style={s.more}>
                  {/* Under the note, once anything was left out, what and why. Each line rises on its own when it changes. */}
                  <View>
                    <Animated.View key={m.note} entering={rise}>
                      <Text variant="caption" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{m.note}</Text>
                    </Animated.View>
                    {!!m.leftOut && (
                      <Animated.View key={m.leftOut} entering={rise}>
                        <Text variant="caption" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{m.leftOut}</Text>
                      </Animated.View>
                    )}
                    {notify && (
                      <Button
                        variant="quiet"
                        title="Tell me when it's ready"
                        onPress={notify.ask}
                        accessibilityHint={notify.settings ? 'Opens Settings to turn on notifications' : 'Turns on notifications'}
                        style={s.quietStart}
                      />
                    )}
                  </View>
                  {/* navigate, not push: a second tap before the game is up finds it there instead of opening another. */}
                  <Press
                    onPress={() => router.navigate('/game')}
                    accessibilityLabel="Play while you wait"
                    accessibilityHint="Opens a small game. Your reel keeps being made"
                    style={[s.pill, { borderColor: colors.line }]}
                  >
                    <Text variant="subhead" style={s.pillLabel} maxFontSizeMultiplier={FIXED_MAX_SCALE}>Play while you wait</Text>
                  </Press>
                </View>
              )}
            </LayoutAnimationConfig>
          </View>
        </View>
        <Grain />
      </View>
    </>
  );
}

/**
 * While `want`: whether notifications are off, so "you can leave" would end with nothing telling you. Then `ask` asks (the system prompt, once) or, once iOS won't ask again, opens Settings. Checked
 * again when the app comes back to the front, from Settings say.
 */
function useNotifyOffer(want: boolean): { ask: () => Promise<void>; settings: boolean } | null {
  const [perm, setPerm] = useState<Notifications.NotificationPermissionsStatus | null>(null);
  const check = () => Notifications.getPermissionsAsync().then(setPerm, () => {});
  useEffect(() => {
    if (!want) return;
    check();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => sub.remove();
  }, [want]);
  if (!want || !perm || perm.granted) return null;
  return {
    settings: !perm.canAskAgain,
    ask: async () => {
      if (perm.canAskAgain) await askNotifications().catch(() => false);
      else await Linking.openSettings();
      await check();
    },
  };
}

// The new line cuts in and rises: the old one is gone at once, so two never sit over each other.
const RISE = { duration: motion.swapMs, easing: motion.ease };
function rise() {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 10 }] },
    animations: { opacity: withTiming(1, RISE), transform: [{ translateY: withTiming(0, RISE) }] },
  };
}

/** Two lines as even as the words allow, the shorter first line winning a tie ("listening to / what was said."). A long reason just wraps. */
function split(text: string): string[][] {
  const w = text.split(' ');
  if (text.length > 30 || w.length < 2) return [w];
  let at = 1;
  let longest = Infinity;
  for (let i = 1; i < w.length; i++) {
    const n = Math.max(w.slice(0, i).join(' ').length, w.slice(i).join(' ').length);
    if (n < longest) {
      longest = n;
      at = i;
    }
  }
  return [w.slice(0, at), w.slice(at)];
}

/** The step's words, big. One header for VoiceOver however many lines it takes. */
function Words({ text }: { text: string }) {
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={text}>
      <LayoutAnimationConfig skipEntering>
        <Animated.View key={text} entering={rise}>
          {split(text).map((line, i) => <BigWords key={i} words={line} variant="displaySmall" />)}
        </Animated.View>
      </LayoutAnimationConfig>
    </View>
  );
}

/** Seven marks: done is a cream dot, the step on now an orange one, breathing; still to do, a ring. Past `of`: all done. */
function Rail({ step, of, breathe }: { step: number; of: number; breathe: boolean }) {
  const { colors } = useTheme();
  const label = step === 0 ? 'starting' : step > of ? `all ${of} steps done` : `step ${step} of ${of}`;
  return (
    <View accessible accessibilityLabel={label} style={s.rail}>
      {Array.from({ length: of }, (_, i) =>
        i + 1 < step ? <View key={i} style={[s.mark, { backgroundColor: colors.text }]} />
        : i + 1 === step ? <Animated.View key={i} style={[s.mark, { backgroundColor: colors.accent }, breathe && breatheStyle]} />
        : <View key={i} style={[s.mark, s.todo, { borderColor: `${colors.text}52` }]} />,
      )}
    </View>
  );
}

const MARK = 8;

// CSS-style, because nothing per frame drives them (Reanimated's transitions and keyframes, as DayPage does).
const fadeAll = { transitionProperty: 'opacity', transitionTimingFunction: motion.easeCss } as const;
const fade = { position: 'absolute', ...fadeAll } as const;
/** A glow's slow wander: out to `to` (dx, dy in pt, scale) and back, over `ms` each way. */
type Drift = [number, number, number];
const DRIFT: Drift[] = [[0, -10, 1.12], [70, 50, 1.25], [-60, -70, 1.15]];
const drift = ([dx, dy, sc]: Drift, ms: number) => ({
  animationName: { from: { transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }] }, to: { transform: [{ translateX: dx }, { translateY: dy }, { scale: sc }] } },
  animationDuration: ms,
  animationTimingFunction: 'ease-in-out',
  animationDirection: 'alternate',
  animationIterationCount: 'infinite',
}) as const;
const breatheStyle = {
  animationName: { from: { transform: [{ scale: 1 }] }, to: { transform: [{ scale: 1.5 }] } },
  animationDuration: 1300,
  animationTimingFunction: 'ease-in-out',
  animationDirection: 'alternate',
  animationIterationCount: 'infinite',
} as const;

const s = StyleSheet.create({
  page: { flex: 1, overflow: 'hidden' },
  abs: { position: 'absolute' },
  top: { paddingHorizontal: space.side },
  down: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1 },
  stage: { position: 'absolute' },
  foot: { paddingHorizontal: space.side },
  rail: { flexDirection: 'row', gap: space.s, marginBottom: space.l },
  mark: { width: MARK, height: MARK, borderRadius: MARK / 2 },
  todo: { borderWidth: 1.5 },
  tail: { minHeight: 104, marginTop: space.m },
  more: { flex: 1, justifyContent: 'space-between', alignItems: 'flex-start', gap: space.s },
  end: { flex: 1, justifyContent: 'flex-end', gap: space.xs },
  pill: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.l, borderRadius: radius.pill, borderWidth: 1 },
  pillLabel: { fontWeight: '600' },
  quietStart: { alignSelf: 'flex-start', marginLeft: -space.m }, // the label lines up with the note above it
});
