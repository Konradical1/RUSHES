import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState, type ComponentProps } from 'react';
import { Pressable, StyleSheet, Text as Digit, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  FadeIn, FadeInDown, ZoomIn, useAnimatedProps, useAnimatedStyle, useReducedMotion,
  useSharedValue, withDelay, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { ordinal } from '@/components/board/maths';
import { Logo, useLaunching, Wordmark } from '@/components/brand';
import { Button, Press, Text } from '@/components/ui';
import { dateLabel, type Replay, type ReplayShot } from '@/data/replay';
import { land, pop, replayChime, success } from '@/lib/feedback';
import { control, dark, fonts, light, motion, OnVideo, radius, shadow, space, statusBar, useTheme } from '@/theme';
import { Print } from './Print';

type Props = {
  replay: Replay; username: string; close: () => void; changeDay: (day: string) => void; retry: () => void;
};
type PhotoProps = { shot: ReplayShot; fail: () => void };
const Stroke = Animated.createAnimatedComponent(Path);
const number = (n: number) => n.toLocaleString('en-US');
// With its mass: Reanimated 4 defaults a spring's to 4, which wobbled this in and out for a second and a half.
const { damping, stiffness, mass } = motion.object;
const enter = (delay = 0) => ZoomIn.springify().damping(damping).stiffness(stiffness).mass(mass).delay(delay);

function Ink({ circle = false }: { circle?: boolean }) {
  const reduced = useReducedMotion();
  const length = circle ? 420 : 300;
  const dash = useSharedValue(reduced ? 0 : length);
  useEffect(() => {
    if (!reduced) dash.set(withDelay(circle ? 0 : 160, withTiming(0, { duration: 200, easing: motion.ease })));
  }, [reduced]);
  const props = useAnimatedProps(() => ({ strokeDashoffset: dash.get() }));
  return (
    <Svg width="100%" height="100%" viewBox={circle ? '0 0 170 100' : '0 0 208 26'} preserveAspectRatio="none">
      <Stroke animatedProps={props} strokeDasharray={[length, length]} fill="none" stroke={light.accent}
        strokeWidth={circle ? 5 : 7} strokeLinecap="round" strokeLinejoin="round"
        d={circle ? 'M33 27 C79 1 155 7 163 37 C177 94 9 120 6 70 Q3 33 86 12' : 'M6 17 Q82 -1 202 10 Q126 10 79 22'} />
    </Svg>
  );
}

function Round({ icon, label, action, disabled }: {
  icon: ComponentProps<typeof SymbolView>['name']; label: string; action: () => void; disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Press style={s.round} accessibilityLabel={label} onPress={action} disabled={disabled}>
      <SymbolView name={icon} size={19} weight="semibold" tintColor={colors.text} />
    </Press>
  );
}

function Reveal({ replay: r, changeDay, fail, size }: Pick<Props, 'replay' | 'changeDay'> & {
  fail: () => void; size: number;
}) {
  const { colors, isDark } = useTheme();
  const best = r.shots.reduce((a, b) => b.score > a.score ? b : a);
  const stack = [...r.shots.filter(x => x !== best), best];
  const digits = String(r.rank);
  const font = Math.min(size * .33, size * 1.16 / (digits.length + 1));
  return (
    <View style={s.reveal}>
      <View style={s.row}>
        <View style={s.round}>{r.older && <Round icon="chevron.left" label="Previous replay" action={() => changeDay(r.older!)} />}</View>
        <Text variant="title" maxFontSizeMultiplier={1.15}>{dateLabel(r.day)}</Text>
        <View style={s.round}>{r.newer && <Round icon="chevron.right" label="Next replay" action={() => changeDay(r.newer!)} />}</View>
      </View>
      <View style={{ width: size, height: size * .69 }}>
        {stack.map((shot, i) => {
          const hero = shot === best;
          const pair = stack.length === 2;
          const x = hero ? (pair ? .36 : .25) : pair ? .14 : i ? .54 : .04;
          return (
            <Animated.View key={shot.id} entering={enter(i * 36)} style={StyleSheet.absoluteFill}>
              <View style={[s.print, !isDark && shadow, { width: size * (hero ? .5 : .42), height: hero ? '100%' : '84%',
                left: size * x, top: hero ? 0 : '10%', transform: [{ rotate: hero ? (pair ? '6deg' : '-4deg') : i ? '15deg' : '-15deg' }] }]}>
                <Image source={shot.uri} style={s.frame} onError={fail} />
              </View>
            </Animated.View>
          );
        })}
        <Animated.View entering={enter(140)} style={[s.sticker, shadow, { width: size * .19, height: size * .19 }]}>
          <View style={{ transform: [{ rotate: '12deg' }] }}><Logo height={size * .06} ink={light.text} /></View>
        </Animated.View>
        <Animated.View entering={enter(160)} style={s.rays}>
          <Svg width={size * .13} height={size * .13} viewBox="0 0 54 50">
            <Path d="M6 23Q7 14 8 4 M22 28 Q31 14 39 8 M30 42L50 36" stroke={colors.accent} fill="none" strokeLinecap="round" strokeWidth={7} />
          </Svg>
        </Animated.View>
      </View>
      <View style={s.center}>
        <Text variant="title" maxFontSizeMultiplier={1.15}>You finished</Text>
        <Animated.View entering={enter(120)} accessible accessibilityLabel={ordinal(r.rank)}>
          <View style={[s.row, s.tilt, { marginTop: font * .17 }]}>
            <Text variant="display" allowFontScaling={false} style={{ fontSize: font }}>{digits}</Text>
            <Text variant="display" allowFontScaling={false} style={{ fontSize: font * .43, marginBottom: font * .32 }}>{ordinal(r.rank).slice(-2)}</Text>
            <View style={s.line}><Ink /></View>
          </View>
        </Animated.View>
        <Text style={s.outOf} color="textMuted" maxFontSizeMultiplier={1.2}>
          {r.players === 1 ? 'You were the only player' : `out of ${number(r.players)} players`}
        </Text>
      </View>
    </View>
  );
}

function Score({ shot, fail, choose, index }: PhotoProps & { choose: () => void; index: number }) {
  const reduced = useReducedMotion();
  const amount = useSharedValue(reduced ? shot.score / 1000 : 0);
  useEffect(() => {
    amount.set(withDelay(index * 30, withTiming(shot.score / 1000, { duration: 200, easing: motion.ease })));
  }, [shot.score]);
  const bar = useAnimatedStyle(() => ({ transform: [{ scaleX: amount.get() }] }));
  return (
    <Animated.View style={s.grow} entering={FadeInDown.duration(motion.swapMs).delay(index * 30)}>
      <Press onPress={choose} style={s.shot}
        accessibilityLabel={`${shot.prompt}, ${ordinal(shot.rank)} of ${shot.entrants}, ${shot.score} points. See close-up`}>
        <Image source={shot.uri} onError={fail} style={StyleSheet.absoluteFill} />
        <LinearGradient colors={['#14110FDB', '#14110F70', '#14110FBD']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
        <View style={s.grow}>
          <Text variant="button" numberOfLines={2} adjustsFontSizeToFit maxFontSizeMultiplier={1.12}>{shot.prompt}</Text>
          <Text variant="subhead" maxFontSizeMultiplier={1.15}>{ordinal(shot.rank)} of {number(shot.entrants)}</Text>
        </View>
        <Text variant="displaySmall">{number(shot.score)}</Text>
        <SymbolView name="chevron.right" size={15} tintColor={dark.text} />
        <View style={s.track}><Animated.View style={[s.bar, bar]} /></View>
      </Press>
    </Animated.View>
  );
}

/** Roll the score on the UI thread. Only the settled value is announced. */
function Column({ char, index, font }: { char: string; index: number; font: number }) {
  const { colors } = useTheme();
  const h = Math.ceil(font * 1.37);
  const y = useSharedValue(0);
  const rolling = char !== ',' && index > 0;
  useEffect(() => {
    if (rolling) y.set(withTiming(-3 * h, { duration: 140 + index * 16, easing: motion.ease }));
  }, [rolling, index, h]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  return (
    <View style={{ height: h, overflow: 'hidden', marginVertical: -font * .19 }}>
      <Animated.View style={style}>
        {(rolling ? [3, 2, 1, 0] : [0]).map(n => (
          <Digit key={n} allowFontScaling={false} style={{ fontFamily: fonts.display, fontSize: font, lineHeight: h,
            height: h, fontVariant: ['tabular-nums'], color: colors.text }}>{n ? (+char + n) % 10 : char}</Digit>
        ))}
      </Animated.View>
    </View>
  );
}

function Tally({ total, font }: { total: number; font: number }) {
  const reduced = useReducedMotion();
  const digits = number(total);
  return (
    <View accessible accessibilityLabel={digits} style={{ flexDirection: 'row' }}>
      {reduced ? <Text variant="display" style={{ fontSize: font }}>{digits}</Text>
        : [...digits].map((char, index) => <Column key={index} {...{ char, index, font }} />)}
    </View>
  );
}

function Scores({ replay, choose, fail, size }: { replay: Replay; choose: (shot: ReplayShot) => void; fail: () => void; size: number }) {
  const { shots, total } = replay;
  return (
    <View style={s.scores}>
      <Text variant="label" color="textMuted">{dateLabel(replay.day).toUpperCase()}</Text>
      <Text variant="heading" maxFontSizeMultiplier={1.15}>{['', 'Your Shot', 'Your Two', 'Your Three'][shots.length]}</Text>
      <Animated.View style={s.row} entering={enter()}>
        <Tally total={total} font={size * .17} />
        <Text variant="title"> pts</Text>
      </Animated.View>
      <OnVideo>
        <View style={[s.cards, { maxHeight: size * .42 * shots.length }]}>
          {shots.map((shot, i) => <Score key={shot.id} {...{ shot, fail }} index={i} choose={() => choose(shot)} />)}
        </View>
      </OnVideo>
    </View>
  );
}

// Fit the actual source into the upper area. The annotation is in image coordinates, never screen percentages.
function Detail({ shot, fail }: PhotoProps) {
  const [ratio, setRatio] = useState<number>();
  const [box, setBox] = useState({ width: 0, height: 0 });
  const { x, y } = shot.note ?? {};
  // Fill the frame for portraits. Keep a wider shot intact when a cover crop would lose its subject.
  const fill = !!ratio && ratio <= .8 && (y ?? 50) > 20 && (y ?? 50) < 78 && box.width / box.height < .8;
  const w = (fill ? Math.max : Math.min)(box.width, box.height * (ratio ?? 1));
  const h = w / (ratio ?? 1);
  return (
    <Animated.View entering={FadeIn.duration(motion.swapMs)} style={s.detail}
      onLayout={e => setBox(e.nativeEvent.layout)}>
      {!fill && <Image source={shot.uri} style={StyleSheet.absoluteFill} blurRadius={36} />}
      <Image source={shot.uri} style={StyleSheet.absoluteFill} contentFit={fill ? "cover" : "contain"} onError={fail}
        onLoad={({ source }) => setRatio(source.width / source.height)} />
      {ratio && x != null && y != null && !shot.face && (
        <View pointerEvents="none" style={{ width: w, height: h }}>
          <View style={[s.ink, { width: w * .49, height: w * .26,
            left: Math.max(0, Math.min(w * .51, w * (x / 100 - .245))),
            top: Math.max(0, Math.min(h - w * .26, h * y / 100 - w * .13)) }]}>
            <Ink circle />
          </View>
        </View>
      )}
      <LinearGradient colors={['#14110F9C', '#14110F00', '#14110F00', dark.bg]} locations={[0, .24, .7, 1]} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

function Notes({ replay, shot, choose, fail }: PhotoProps & { replay: Replay; choose: (shot: ReplayShot) => void }) {
  return (
    <View style={s.notes}>
      <Animated.View key={shot.id} entering={FadeInDown.duration(motion.swapMs)} style={s.copy}>
        <View style={s.row}>
          <Logo height={14} />
          <Text variant="label" numberOfLines={1} adjustsFontSizeToFit style={s.grow}>
            {shot.note || shot.line ? 'AI CLOSE-UP' : 'CLOSE-UP'}  /  {shot.prompt.toUpperCase()}
          </Text>
        </View>
        <Text variant="hero" numberOfLines={1} adjustsFontSizeToFit>{shot.note?.title ?? ordinal(shot.rank) + ' place'}</Text>
        <Text numberOfLines={4} adjustsFontSizeToFit maxFontSizeMultiplier={1.18}>
          {shot.note?.body ?? shot.line ?? `${number(shot.score)} points out of 1,000.`}
        </Text>
      </Animated.View>
      {replay.shots.length > 1 && (
        <View style={s.thumbs}>
          {replay.shots.map(item => (
            <Press key={item.id} style={[s.thumb, item === shot && { borderColor: dark.accent }]}
              onPress={() => choose(item)} accessibilityLabel={item.prompt} accessibilityState={{ selected: item === shot }}>
              <Image style={s.thumbImage} source={item.uri} onError={fail} />
            </Press>
          ))}
        </View>
      )}
    </View>
  );
}

const chapters = ['See my scores', 'See AI close-up', 'Make my print'];
export function DailyReplay(props: Props) {
  const { replay, close, retry, username } = props;
  const safe = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { colors, isDark } = useTheme();
  const size = Math.max(160, Math.min(width * .94, (height - safe.top - safe.bottom - 180) * .59));
  const [page, setPage] = useState(0);
  const best = replay.shots.reduce((a, b) => a.score >= b.score ? a : b);
  const [shot, choose] = useState(best);
  const [sound, toggle] = useState(false);
  const [failed, setFailed] = useState(false);
  const fail = () => setFailed(true);
  const launching = useLaunching();
  const notes = page === 2;
  const back = () => setPage(page - 1);
  const go = (n: number) => {
    if (n < 0 || n > 3) return;
    if (n !== 0) sound ? pop() : land();
    else choose(best);
    setPage(n);
  };
  const swipe = usePanGesture({
    activeOffsetX: [-20, 20], failOffsetY: [-30, 30],
    onDeactivate: e => {
      if (!e.canceled && (Math.abs(e.translationX) > 54 || Math.abs(e.velocityX) > 550))
        scheduleOnRN(go, page + (e.translationX < 0 ? 1 : -1));
    },
  });
  useEffect(() => {
    if (launching || page !== 0) return;
    const t = setTimeout(() => { success(); if (sound) replayChime(); }, 160);
    return () => clearTimeout(t);
  }, [launching, page]);
  if (launching) return null;

  const frame = (
    <Pressable accessible={false}
      onPress={({ nativeEvent }) => {
        if (nativeEvent.pageX < width / 2) go(page - 1);
        else if (page === 3) close();
        else go(page + 1);
      }}
      style={[s.screen, { paddingTop: safe.top + space.s, paddingBottom: Math.max(space.l, safe.bottom), backgroundColor: notes ? dark.bg : colors.bg }]}>
      <Stack.Screen options={statusBar(notes || isDark ? 'light' : 'dark')} />
      {notes && <Detail key={shot.id} shot={shot} fail={fail} />}
      <View style={s.meter}>
        {[0,1,2,3].map(i => <View key={i} style={[s.segment, { backgroundColor: i <= page ? colors.accent : notes ? '#FFFFFF70' : colors.fill }]} />)}
      </View>
      <View style={s.header}>
        <View style={s.side}>
          <Round icon="xmark" label="Close replay" action={close} />
          {page > 0 && <Round icon="chevron.left" label="Back" action={back} />}
        </View>
        <View style={s.row}><Wordmark width={84} ink={notes ? dark.text : undefined} /><Logo height={17} /></View>
        <View style={[s.side, s.end]}>
          <Round icon={sound ? 'speaker.wave.2.fill' : 'speaker.slash.fill'} label={sound ? 'Mute replay' : 'Enable sounds'}
            action={() => { if (!sound) replayChime(); toggle(!sound); }} />
        </View>
      </View>
      {failed ? (
        <View style={s.reveal}>
          <Text>Couldn’t load a photo.</Text><Button title="Try again" onPress={retry} />
        </View>
      ) : page === 3 ? (
        <Print {...{ replay, shot, username, retry, close }} restart={() => go(0)} />
      ) : (
        <>
          {page === 0 && <Reveal {...props} {...{ size, fail }} />}
          {page === 1 && <Scores {...{ replay, fail, size }} choose={s => { choose(s); go(2); }} />}
          {notes && <Notes {...{ replay, shot, choose, fail }} />}
          <Press style={s.next} onPress={() => go(page + 1)}>
            <Text variant="button" color="onAccent" maxFontSizeMultiplier={1.25}>{chapters[page]}</Text>
            <SymbolView name="arrow.right" weight="bold" size={19} tintColor={colors.onAccent} />
          </Press>
        </>
      )}
    </Pressable>
  );
  return <GestureDetector gesture={swipe}>{notes ? <OnVideo>{frame}</OnVideo> : frame}</GestureDetector>;
}

const s = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: space.side },
  grow: { flex: 1 },
  center: { alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44 },
  meter: { flexDirection: 'row', gap: space.xs },
  segment: { flex: 1, height: space.xs, borderRadius: radius.pill },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.xs, marginHorizontal: -space.s },
  round: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  side: { width: 88, flexDirection: 'row' },
  end: { justifyContent: 'flex-end' },
  next: { minHeight: control.main, flexDirection: 'row', gap: space.m, alignItems: 'center', justifyContent: 'center', backgroundColor: light.accent, borderRadius: radius.pill },
  reveal: { flex: 1, alignItems: 'center', justifyContent: 'space-evenly', paddingBottom: space.l },
  print: { position: 'absolute', padding: 6, backgroundColor: light.surface, borderRadius: radius.card },
  frame: { flex: 1, borderRadius: radius.card - 6 },
  sticker: { position: 'absolute', bottom: '-5%', right: '17%', backgroundColor: light.surface, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  rays: { position: 'absolute', top: '-10%', right: '10%' },
  tilt: { transform: [{ rotate: '-4deg' }], gap: 0 },
  line: { position: 'absolute', height: '20%', bottom: '5%', width: '100%' },
  outOf: { marginTop: space.s },
  scores: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.s, paddingVertical: space.xl },
  cards: { flex: 1, alignSelf: 'stretch', gap: space.m, marginTop: space.s },
  shot: { flex: 1, backgroundColor: dark.surface, flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.l, paddingBottom: space.s, overflow: 'hidden', borderRadius: radius.card },
  track: { position: 'absolute', bottom: 0, left: 0, right: 0, height: space.s, backgroundColor: '#FFFFFF55' },
  bar: { flex: 1, transformOrigin: 'left', backgroundColor: dark.accent, borderTopRightRadius: space.xs, borderBottomRightRadius: space.xs },
  detail: { position: 'absolute', top: 0, left: 0, right: 0, height: '75%', overflow: 'hidden', justifyContent: 'center', alignItems: 'center' },
  ink: { position: 'absolute', transform: [{ rotate: '-9deg' }] },
  notes: { flex: 1, justifyContent: 'flex-end', gap: space.l, paddingBottom: space.l },
  copy: { gap: space.xs },
  thumbs: { flexDirection: 'row', gap: space.s, justifyContent: 'center' },
  thumb: { width: 56, height: 62, borderWidth: 3, borderColor: 'transparent', borderRadius: radius.tile + 4, padding: 2 },
  thumbImage: { flex: 1, borderRadius: radius.tile },
});
