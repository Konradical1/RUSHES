import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Grain } from '@/components/film';
import { Review } from '@/components/style/Review';
import { Backdrop, CENTRE, Wheel } from '@/components/style/Wheel';
import { BigWords, Button, Press, Text } from '@/components/ui';
import { CONSENT, useStore } from '@/data/store';
import { success } from '@/lib/feedback';
import { dropEarly, noteNow, prepareEarly } from '@/lib/make';
import { FIXED_MAX_SCALE, motion, OnVideo, radius, space, useTheme, videoChrome } from '@/theme';

const TOP = 48;
const BUTTON = 56; // the main button's height

/**
 * Pick a style, before every make: the style names as a wheel of big words, the centred one picked, its picture dimmed
 * behind. It always opens on "surprise me." with nothing picked, which lets the server choose ('auto'). The button
 * starts the make (asking for AI consent first if it was skipped) and hands over to the making screen without waiting.
 * It opens as Home turning into it. The stack dissolves Home into this screen in 180 ms while the title and the
 * wheel settle up to size. Through the dissolve this screen's button sits exactly on Home's "Make my reel", so the
 * two read as one button whose words change; when the dissolve is done it springs down and out to its full width.
 * Params: kind 'daily' (default) or 'remake'; from "x,y,width,height", the button on Home that opened it.
 */
export default function StyleScreen() {
  const params = useLocalSearchParams<{ kind?: string; from?: string }>();
  const kind = params.kind === 'remake' ? 'remake' : 'daily';
  const { genres, roll, me, setMe, makeReel, remakesWeek } = useStore();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const foot = insets.bottom || space.xl;
  // Where the button starts, off its own place: Home's button, or nowhere (a remake, a deep link, Reduce Motion).
  const [x = space.side, y = height - foot - BUTTON, w = width - 2 * space.side] = reduced ? [] : (params.from?.split(',').map(Number) ?? []);
  const [area, setArea] = useState<{ y: number; height: number } | null>(null);
  const enter = useSharedValue(reduced ? 1 : 0);
  // Nothing starts before the wheel is up and drawn: building it holds the screen for a few frames, and a spring
  // started before that is over by the time it can be seen.
  // The button moves only when the stack says the dissolve is over: any sooner and Home's button, still fading
  // out, shows beside it as a second one.
  const navigation = useNavigation();
  const out = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    const start = () => out.set(withSpring(1, motion.snap));
    const off = navigation.addListener('transitionEnd' as never, start);
    const late = setTimeout(start, 600); // never told (opened by a link, no transition): grow anyway
    return () => {
      off();
      clearTimeout(late);
    };
  }, [navigation]);
  const up = !!area;
  useEffect(() => {
    if (!up) return;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        enter.set(withSpring(1, motion.snap));
      }),
    );
  }, [up]);
  const grow = useAnimatedStyle(() => {
    const e = 1 - out.get();
    return {
      marginLeft: e * (x - space.side),
      marginRight: e * (width - space.side - x - w),
      transform: [{ translateY: e * (y - (height - foot - BUTTON)) }],
    };
  });
  const settle = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, enter.get())), transform: [{ scale: 0.94 + 0.06 * enter.get() }] }));
  const pos = useSharedValue(0); // the wheel's scroll, in lines
  const [at, setAt] = useState(0); // the centred line: 0 is surprise me
  const [reviewing, setReviewing] = useState(false);
  // Off on every visit: sharing is chosen for one make at a time (the worker deletes the uploads once the reel is made).
  const [share, setShare] = useState(false);
  const gone = useRef(false);
  const asking = useRef(false);
  const left = useRef(false);
  // Closed while "I agree" was still saving: the late go() must not start a make and replace Home with it.
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);

  const picked = at > 0 ? genres[at - 1] : undefined;
  // Remaking the weekly reel takes from the week, so it needs no clips today.
  const clips = kind === 'remake' && remakesWeek ? roll.weekCount : roll.picked.length;

  // The picked items are got ready while the style is picked (make.ts prepareEarly, PREPARE_EARLY in lib/rules.ts): only
  // into the phone's cache, nothing is sent before the button. The make started below takes them over; a changed pick
  // swaps what changed, and leaving without a make throws them away.
  const pickedIds = roll.picked.map((i) => i.id).join();
  useEffect(() => {
    if (!(kind === 'remake' && remakesWeek)) prepareEarly(roll.picked);
  }, [pickedIds]);
  useEffect(() => dropEarly, []);
  // Sending as you go (PREPARE_DAY): the tap is near, so the worker writes notes for what went ahead first.
  useEffect(() => {
    if (me.prepareAt) noteNow();
  }, []);

  const go = () => {
    if (gone.current || left.current) return; // one make per visit, however fast the button is pressed again
    gone.current = true;
    makeReel(kind, picked?.id ?? 'auto', share); // not awaited: the making screen follows the job from here
    success();
    router.replace('/making');
  };
  // Consent skipped in onboarding is asked for here, in the same words, before anything leaves the phone. One alert at
  // a time: a quick second press would queue another, which iOS then shows over the making screen.
  const ask = () => {
    if (asking.current) return;
    asking.current = true;
    Alert.alert('One thing first', CONSENT, [
      {
        text: 'Not now',
        style: 'cancel',
        onPress: () => {
          asking.current = false;
        },
      },
      {
        text: 'I agree',
        onPress: async () => {
          const saved = await setMe({ aiConsentAt: new Date().toISOString() }).catch(() => false); // a throw must not leave the button dead
          asking.current = false;
          if (saved) go();
        },
      },
    ]);
  };

  return (
    <OnVideo>
      <View style={s.page}>
        <Backdrop genres={genres} pos={pos} y={area && area.y + Math.round(area.height * CENTRE)} />
        <Animated.View style={[s.body, settle]}>
        <View style={[s.top, { marginTop: insets.top }]}>
          <Close />
          {kind === 'remake' ? (
            <Text variant="caption" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.note}>you can remake it twice a day.</Text>
          ) : (
            <Press
              onPress={() => setReviewing(true)}
              accessibilityLabel={`${count(clips)} going in. Review`}
              accessibilityHint="Shows what goes into your reel"
              style={s.review}
            >
              <Text variant="subhead" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.strong}>{count(clips)}</Text>
              <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.underline}>review</Text>
            </Press>
          )}
        </View>
        <BigWords words={['pick', 'a', 'style.']} variant="displaySmall" style={s.title} />
        <View
          style={s.wheel}
          onLayout={(e) => {
            const { y, height } = e.nativeEvent.layout;
            setArea((a) => (a?.y === y && a.height === height ? a : { y, height }));
          }}
        >
          {area && <Wheel genres={genres} pos={pos} height={area.height} at={at} onCentre={setAt} />}
        </View>
        </Animated.View>
        <Animated.View style={[s.share, settle]}>
          <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.grow}>share these clips to help make RUSHES better</Text>
          <Switch
            value={share}
            onValueChange={setShare}
            trackColor={{ true: videoChrome.accent }}
            accessibilityLabel="Share these clips to help make RUSHES better"
            accessibilityHint="Keeps this day's photos and videos to improve RUSHES, until you stop sharing"
          />
        </Animated.View>
        <Animated.View style={[s.foot, { paddingBottom: foot }, grow]}>
          <Button
            title={picked ? `Go with ${picked.name}` : 'Surprise me'}
            onPress={me.aiConsentAt ? go : ask}
            // A remake sends today's clips again too (the weekly reel's, the week's), so it needs them as much as the daily one.
            disabled={!clips}
            accessibilityHint={picked ? 'Starts making your reel in this style' : 'RUSHES picks the style and starts making your reel'}
          />
        </Animated.View>
        <Grain />
        {kind === 'daily' && <Review open={reviewing} onClose={() => setReviewing(false)} />}
      </View>
    </OnVideo>
  );
}

const count = (n: number) => (n === 0 ? 'no clips' : `${n} ${n === 1 ? 'clip' : 'clips'}`);

/** Back to Home. The screen cannot be swiped away (a drag on the wheel must never close it), so this is the way out. */
function Close() {
  const { colors } = useTheme();
  return (
    <Press onPress={() => router.back()} accessibilityLabel="Close" accessibilityHint="Goes back without making a reel" style={[s.close, { backgroundColor: `${colors.text}14` }]}>
      <SymbolView name="xmark" size={18} weight="semibold" tintColor={colors.text} />
    </Press>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, overflow: 'hidden', backgroundColor: videoChrome.bg },
  body: { flex: 1 },
  top: { height: TOP, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.side },
  close: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  review: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space.s },
  // At large text on a narrow phone it wraps beside the close button instead of running off the edge.
  note: { flexShrink: 1, marginLeft: space.m, textAlign: 'right' },
  strong: { fontWeight: '600' },
  underline: { textDecorationLine: 'underline' },
  title: { marginTop: space.m, paddingHorizontal: space.side },
  wheel: { flex: 1, marginTop: space.xs },
  share: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.side, paddingTop: space.m },
  grow: { flex: 1 },
  foot: { paddingHorizontal: space.side, paddingTop: space.l },
});
