import { DatePicker, Host } from '@expo/ui/swift-ui';
import { datePickerStyle, labelsHidden } from '@expo/ui/swift-ui/modifiers';
import { requestPermissionsAsync as askPhotos } from 'expo-media-library';
import { requestPermissionsAsync as askNotifications } from 'expo-notifications';
import { Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Keyboard, KeyboardAvoidingView, Linking, Pressable, StyleSheet, useWindowDimensions, View, type HostInstance } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Dot, useDot, useStageRect, type Frame, type Shape } from '@/components/onboarding/Dot';
import { Lens } from '@/components/onboarding/Lens';
import { NameField } from '@/components/onboarding/NameField';
import { Premiere } from '@/components/onboarding/Premiere';
import { isoDate, isUnder13, usernameProblem } from '@/lib/rules';
import { Samples } from '@/components/onboarding/Samples';
import { MeasureWords, Words, type Copy, type Stop } from '@/components/onboarding/Words';
import { Button, Text } from '@/components/ui';
import { useStore } from '@/data/store';
import type { Style } from '@/data/types';
import { pop, success, tap } from '@/lib/feedback';
import { light, motion, space, statusBar, useTheme } from '@/theme';

// Each entry in `words` is a unit that never breaks, which sets the line breaks.
const PAGES: Copy[] = [
  { words: ['rushes.'], line: 'your day, cut into a trailer. you did nothing.' },
  { words: ['film.', 'cut.', 'premiere.'], lines: ['dumb stuff, all day', 'we do that part', "9 pm. everyone's at once."] },
  { words: ['how old', 'are you.'], line: "we have to ask. it's the law, not us." },
  { words: ['brace', 'yourself.'], line: "we're about to go through your camera roll. last 7 days only." },
  { words: ['pick your', 'poison.'], line: "tap the ones you'd actually post." },
  { words: ['one buzz', 'a day.'], line: "everyone gets it at the same moment. you get two minutes to film whatever you're doing." },
  { words: [] }, // 3. 2. 1. is drawn by <Premiere> on the flooded screen
  { words: ['name', 'yourself.'], line: 'this is how friends find you.' },
];
const UNDER_13: Copy = { words: ['come back', 'at 13.'], line: 'rushes is for 13 and up. nothing was saved.' };
const NO_PHOTOS: Copy = { words: ['fine.', 'be', 'mysterious.'], line: 'film clips in the app instead. you can turn photos on later in Settings.' };
const EMPTY_ROLL: Copy = { ...PAGES[3], line: 'nothing in 7 days. impressive.' }; // same words, so only the line swaps
const ALL_WORDS = [...new Set([...PAGES, UNDER_13, NO_PHOTOS].flatMap((c) => c.words))];

const CUT_MS = 6000; // the fake "cutting" that starts on the photos page
const TRANSITION_MS = 650; // taps are ignored this long after a page change
const LAND_DELAY = 220; // the dot leaves for the new full stop as the new words rise
const JOB_DELAY = 420; // a beat on the full stop before the dot does the page's job
const DEFAULT_BIRTHDAY = new Date(2010, 5, 15);

type Photos = 'ask' | 'allowed' | 'denied';

export default function Onboarding() {
  const { me, setMe } = useStore();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const stage = useRef<HostInstance>(null);
  const dot = useDot();

  const [page, setPage] = useState(me.onboardingPage);
  const [dir, setDir] = useState<1 | -1>(1);
  const [moved, setMoved] = useState(me.onboardingPage === 0);
  const [under13, setUnder13] = useState(false);
  const [photos, setPhotos] = useState<Photos>('ask');
  const [emptyRoll, setEmptyRoll] = useState(false);
  const [birthday, setBirthday] = useState(() => (me.birthday ? new Date(`${me.birthday}T12:00`) : DEFAULT_BIRTHDAY));
  const [liked, setLiked] = useState<Style[]>(me.likedStyles);
  const [name, setName] = useState(me.username);
  const [reelOn, setReelOn] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [measured, setMeasured] = useState(false);
  const [stops, setStops] = useState<{ id: string; list: Stop[] } | null>(null);
  const [job, setJob] = useState<{ id: string; shape: Shape } | null>(null);
  const busy = useRef(false);
  const cutReadyAt = useRef(me.onboardingPage > 3 ? 0 : Infinity);

  const denied = page === 3 && photos === 'denied';
  const blocked = page === 2 && under13;
  // With the keyboard up on the last page the small line steps aside, so the field and button both fit.
  const copy = blocked ? UNDER_13
    : denied ? NO_PHOTOS
    : page === 3 && emptyRoll ? EMPTY_ROLL
    : page === 7 && keyboard ? { words: PAGES[7].words }
    : PAGES[page];
  const id = `${page}${blocked ? '-13' : ''}${denied ? '-denied' : ''}`;
  const pageStops = stops?.id === id ? stops.list : copy.words.length ? null : [];
  const stop = pageStops?.[pageStops.length - 1];
  const canBack = page >= 1 && page <= 5 && !blocked && !leaving;

  /** Every page change and swap of words goes through here. Taps on `go` mid-transition are ignored. */
  const change = (next: () => void, back = false) => {
    busy.current = true;
    setTimeout(() => (busy.current = false), TRANSITION_MS);
    pop();
    setMoved(true);
    setDir(back ? -1 : 1);
    // One frame later, so the outgoing words have re-rendered with the right exit direction.
    requestAnimationFrame(next);
  };
  const toPage = (next: number) =>
    change(() => {
      setPage(next);
      setMe({ onboardingPage: next });
    }, next < page);
  const go = (next: number) => {
    if (!busy.current) toPage(next);
  };

  const reportJob = (shape: Shape) =>
    setJob((j) => (j?.id === id && JSON.stringify(j.shape) === JSON.stringify(shape) ? j : { id, shape }));

  // ---------- the dot: land on the new full stop, then do this page's job ----------

  const atStop = (s: Stop): Shape => ({ x: s.x, y: s.y, w: s.d, h: s.d });
  const target = ((): Shape | null => {
    if (!pageStops) return null;
    if (page === 6) {
      const d = 24;
      return { x: width / 2, y: height / 2, w: d, h: d, scale: (Math.hypot(width, height) / d) * 1.05 };
    }
    if (!stop) return null;
    if (id === '2' || id === '3' || id === '7') return job?.id === id ? job.shape : null;
    if (page === 5) {
      // A notification badge on the top-right corner of the last word.
      const d = Math.round(stop.size * 0.3);
      return { x: stop.right - d * 0.35, y: stop.top + stop.size * 0.17, w: d, h: d };
    }
    return atStop(stop);
  })();

  const landed = useRef<string | null>(null);
  const targetKey = target && `${id}|${JSON.stringify(target)}|${JSON.stringify(pageStops)}`;
  useEffect(() => {
    if (!target || leaving) return;
    const first = landed.current === null;
    const fresh = landed.current !== id;
    landed.current = id;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (fn: () => void, ms: number) => timers.push(setTimeout(fn, Math.max(0, ms)));

    let done: number;
    if (first) {
      if (page === 0 && moved) {
        // A first-ever launch: the words rise, then the dot drops in as their full stop.
        dot.play([{ shape: { ...target, w: 0, h: 0 } }], true);
        done = dot.play([{ shape: target, delay: 520 }]);
      } else done = dot.play([{ shape: target }], true);
    } else if (!fresh) {
      done = dot.play([{ shape: target, quick: page === 7 }]);
    } else {
      const frames: Frame[] = [];
      const jobDiffers = stop && JSON.stringify(atStop(stop)) !== JSON.stringify(target);
      if (stop) frames.push({ shape: atStop(stop), delay: LAND_DELAY });
      if (!stop || jobDiffers) frames.push({ shape: target, delay: stop ? JOB_DELAY : LAND_DELAY });
      done = dot.play(frames);
      if (jobDiffers && page !== 5) later(pop, done - 380);
    }
    if (page === 0) dot.pulse(done);
    if (page === 1 && pageStops && stop) {
      dot.split(atStop(stop), pageStops.slice(0, -1), first ? 0 : done + 120, first && !moved);
      if (!first || moved) later(pop, done + 120);
    }
    if (page === 5) {
      for (const k of [0, 1, 2]) {
        later(() => {
          dot.shake();
          tap();
        }, done + 150 + k * 2200);
      }
    }
    if (page === 7) dot.blink();
    return () => timers.forEach(clearTimeout);
  }, [targetKey, leaving]);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', () => setKeyboard(true));
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboard(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  // ---------- actions ----------

  const back = () => {
    if (canBack) go(page - 1);
  };
  const edge = usePanGesture({
    enabled: canBack,
    runOnJS: true,
    activeOffsetX: 16,
    failOffsetY: [-24, 24],
    onDeactivate: (e) => {
      if (!e.canceled && e.translationX > 56) back();
    },
  });

  const confirmAge = () => {
    if (isUnder13(birthday, new Date())) {
      setMe({ birthday: null }); // an earlier, older answer must not survive either
      change(() => setUnder13(true));
    } else {
      setMe({ birthday: isoDate(birthday) });
      go(3);
    }
  };

  const allowPhotos = async () => {
    const res = await askPhotos().catch(() => null);
    if (cutReadyAt.current === Infinity) cutReadyAt.current = Date.now() + CUT_MS;
    if (res?.granted) setPhotos('allowed');
    else change(() => setPhotos('denied'));
  };

  const toggleStyle = (style: Style) => {
    const next = liked.includes(style) ? liked.filter((s) => s !== style) : [...liked, style];
    setLiked(next);
    setMe({ likedStyles: next });
  };

  const allowNotifications = async () => {
    await askNotifications().catch(() => null);
    toPage(6);
  };

  const valid = name.length > 0 && !usernameProblem(name);
  const finish = () => {
    if (!valid || busy.current) return;
    busy.current = true;
    Keyboard.dismiss();
    success();
    setLeaving(true);
    // The dot shrinks toward the top centre, where Home's countdown pill lives.
    dot.play([{ shape: { x: width / 2, y: insets.top + 22, w: 0, h: 0 } }]);
    setTimeout(() => setMe({ username: name, onboarded: true, onboardingPage: 0 }), 480);
  };

  // ---------- page bodies and controls ----------

  const body = (() => {
    if (page === 2 && !under13) return <Birthday stage={stage} value={birthday} onChange={setBirthday} onJob={reportJob} />;
    if (page === 3 && !denied) {
      return <Lens stage={stage} allowed={photos === 'allowed'} onJob={reportJob} onNone={() => !emptyRoll && change(() => setEmptyRoll(true))} />;
    }
    if (page === 4) return <Samples stage={stage} stop={stop} liked={liked} onToggle={toggleStyle} />;
    if (page === 7) {
      return <NameField stage={stage} value={name} onChange={setName} onSubmit={finish} onJob={reportJob} focusAfter={TRANSITION_MS + 150} />;
    }
    return null;
  })();

  const controls = (() => {
    switch (page) {
      case 0: return <Button title="ok go" onPress={() => go(1)} />;
      case 1: return <Button title="Got it" onPress={() => go(2)} />;
      case 2: return under13 ? null : <Button title="That's me" onPress={confirmAge} />;
      case 3:
        if (photos === 'ask') return <Button title="Allow photos" onPress={allowPhotos} />;
        return (
          <>
            <Button title="Keep going" onPress={() => go(4)} />
            {denied && <Button variant="quiet" title="Open Settings" onPress={() => Linking.openSettings()} />}
          </>
        );
      case 4: return <Button title={liked.length ? 'These ones' : 'Surprise me'} onPress={() => go(5)} />;
      case 5:
        return (
          <>
            <Button title="Allow notifications" onPress={allowNotifications} />
            <Button variant="quiet" title="Not now" onPress={() => go(6)} />
          </>
        );
      case 7:
        return (
          <>
            <Button title="Start my streak" onPress={finish} disabled={!valid} />
            <Text variant="caption" color="textMuted" maxFontSizeMultiplier={1.4} style={s.legal}>
              By continuing you agree to the Terms and Privacy Policy.
            </Text>
          </>
        );
      default: return null;
    }
  })();

  const flooded = page === 6;
  return (
    <View ref={stage} style={[s.fill, { backgroundColor: colors.bg }]}>
      <Stack.Screen options={statusBar(flooded ? (reelOn ? 'light' : 'dark') : 'auto')} />
      <Animated.View style={[s.fill, s.fade, { opacity: leaving ? 0 : 1 }]}>
        <GestureDetector gesture={edge}>
          <View style={s.edge} />
        </GestureDetector>
        {/* The keyboard covers the home indicator, so take back the safe-area padding the controls add. */}
        <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={-insets.bottom} style={s.fill}>
          {/* Page 1 is the title card: its words sit just above the button. Its own view, so they leave from
              there instead of jumping to the top with the next page's layout. */}
          <View key={page === 0 ? 'cover' : 'page'} style={[s.content, { paddingTop: insets.top + (page === 7 ? 48 : 88) }, page === 0 && s.cover]}>
            {measured ? (
              <>
                <Words copy={copy} id={id} stage={stage} animate={moved} dir={dir} onStops={(k, list) => setStops({ id: k, list })} />
                {body}
              </>
            ) : (
              <MeasureWords words={ALL_WORDS} onReady={() => setMeasured(true)} />
            )}
          </View>
          <View style={[s.controls, { paddingBottom: insets.bottom + space.s }]}>{controls}</View>
        </KeyboardAvoidingView>
        {canBack && (
          <Pressable onPress={back} accessibilityRole="button" accessibilityLabel="Back" style={[s.back, { top: insets.top + 20 }]}>
            <SymbolView name="chevron.left" size={22} weight="semibold" tintColor={colors.text} />
          </Pressable>
        )}
      </Animated.View>
      <Dot dot={dot} />
      {!reelOn && <Progress page={page} ink={flooded} top={insets.top + space.s} hidden={leaving} />}
      {flooded && <Premiere readyAt={cutReadyAt.current} onPlaying={setReelOn} onKeep={() => go(7)} />}
    </View>
  );
}

/** Eight thin story-style segments; reached ones are filled. Ink on the orange page. */
function Progress({ page, ink, top, hidden }: { page: number; ink: boolean; top: number; hidden: boolean }) {
  const { colors } = useTheme();
  return (
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${page + 1} of ${PAGES.length}`}
      style={[s.progress, s.fade, { top, opacity: hidden ? 0 : 1 }]}
    >
      {PAGES.map((_, i) => (
        <Animated.View
          key={i}
          style={[
            s.segment,
            { backgroundColor: i <= page ? (ink ? colors.onAccent : colors.accent) : ink ? light.line : colors.line },
          ]}
        />
      ))}
    </Animated.View>
  );
}

/** Page 3: the system date picker as wheels; the dot becomes a short underline beneath it. */
function Birthday({ stage, value, onChange, onJob }: {
  stage: RefObject<HostInstance | null>; value: Date; onChange: (d: Date) => void; onJob: (s: Shape) => void;
}) {
  const { isDark } = useTheme();
  const { ref, rect, onLayout } = useStageRect(stage);
  useEffect(() => {
    if (rect) onJob({ x: rect.x + rect.w / 2, y: rect.y + rect.h + space.xs, w: 56, h: 4 });
  }, [rect]);
  return (
    <View ref={ref} onLayout={onLayout} style={s.picker}>
      <Host matchContents={{ vertical: true }} alignment="top" colorScheme={isDark ? 'dark' : 'light'} style={s.host}>
        <DatePicker
          title="Birthday"
          selection={value}
          range={{ start: new Date(1900, 0, 1), end: new Date() }}
          displayedComponents={['date']}
          onDateChange={onChange}
          modifiers={[datePickerStyle('wheel'), labelsHidden()]}
        />
      </Host>
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  fade: { transitionProperty: 'opacity', transitionDuration: motion.fadeMs },
  edge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: space.l, zIndex: 1 },
  content: { flex: 1, paddingHorizontal: space.side },
  cover: { justifyContent: 'flex-end', paddingBottom: space.xxl },
  controls: { paddingHorizontal: space.side, paddingTop: space.l, gap: space.xs },
  legal: { textAlign: 'center', marginTop: space.s },
  progress: { position: 'absolute', left: space.side, right: space.side, flexDirection: 'row', gap: space.xs },
  segment: { flex: 1, height: 3, borderRadius: 1.5, transitionProperty: 'backgroundColor', transitionDuration: motion.fadeMs },
  back: { position: 'absolute', left: 4, width: 44, height: 44, alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  picker: { marginTop: space.xl },
  host: { alignSelf: 'stretch' },
});
