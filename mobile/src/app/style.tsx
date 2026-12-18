import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Grain } from '@/components/film';
import { TESTER } from '@/components/home/ReelPage';
import { Review } from '@/components/style/Review';
import { Backdrop, CENTRE, Wheel } from '@/components/style/Wheel';
import { SymbolView } from '@/components/Symbol';
import { BigWords, Button, Press, Text } from '@/components/ui';
import { CONSENT, consented, consentFor, useStore, yes } from '@/data/store';
import { fail, success } from '@/lib/feedback';
import { whyNot } from '@/lib/localreel';
import { dropEarly, noteNow, prepareEarly } from '@/lib/make';
import { LOCAL_STYLES } from '@/lib/rules';
import { supabase } from '@/lib/supabase';
import { FIXED_MAX_SCALE, motion, OnVideo, radius, space, useTheme, videoChrome } from '@/theme';

const TOP = 48;
const BUTTON = 56; // the main button's height
const STYLES_RETRY_MS = 5000; // no styles: how often to ask for them again

/**
 * Pick a style, before every make: the style names as a wheel of big words, the centred one picked, its picture dimmed
 * behind. It always opens on "surprise me." with nothing picked, which lets the server choose ('auto'). The button
 * starts the make (asking for AI consent first if it was skipped) and hands over to the making screen without waiting.
 * It opens as Home turning into it. The stack dissolves Home into this screen in 180 ms while the title and the
 * wheel settle up to size. Through the dissolve this screen's button sits exactly on Home's "Make my reel", so the
 * two read as one button whose words change; when the dissolve is done it springs down and out to its full width.
 * Params: kind 'daily' (default) or 'remake'; from "x,y,width,height", the button on Home that opened it.
 * Made on the phone (words only, on phone), only recap and roast can be picked: the rest say they need best. A saved
 * way this phone can't make reels by sends the button to the way picker instead of making one.
 */
export default function StyleScreen() {
  const params = useLocalSearchParams<{ kind?: string; from?: string }>();
  const kind = params.kind === 'remake' ? 'remake' : 'daily';
  const { genres, roll, me, setMe, makeReel, remakesWeek, addFromRoll, clearError, loadGenres } = useStore();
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
  const picking = useRef(false); // the first reel: how it is made is being asked (app/way.tsx), and the make goes on after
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
  const way = me.way ?? 'server';
  const onPhone = way !== 'server';
  const needsBest = onPhone && !!picked && !LOCAL_STYLES.includes(picked.id);
  // Remaking the weekly reel takes the best of the week, so it needs no clips today, and there is no pick to review.
  const weekly = kind === 'remake' && remakesWeek;
  const clips = weekly ? roll.weekCount : roll.picked.length;

  // How many remakes are left today, as the server counts them; null while asking, with no answer, or with no limit (dev).
  // On phone has no job to count, so no limit: nothing is asked.
  const [remakes, setRemakes] = useState<number | null>(null);
  useEffect(() => {
    if (kind !== 'remake' || way === 'phone') return;
    Promise.resolve(supabase.rpc('remakes_left', { day: roll.day })).then(({ data }) => typeof data === 'number' && setRemakes(data), () => {});
  }, []);

  // The styles come with everything else at launch: offline, or still on their way, the wheel has only surprise me.
  // Then they're asked for on their own, now and every few seconds while this is open, until they come.
  const none = !genres.length;
  const [noStyles, setNoStyles] = useState(false);
  useEffect(() => {
    if (!none) return;
    const ask = () => loadGenres().then((ok) => !ok && setNoStyles(true));
    ask();
    const again = setInterval(ask, STYLES_RETRY_MS);
    return () => clearInterval(again);
  }, [none]);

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
    if (me.prepareAt && !onPhone) noteNow();
  }, []);

  const go = () => {
    if (gone.current || left.current) return; // one make per visit, however fast the button is pressed again
    gone.current = true;
    makeReel(kind, picked?.id ?? 'auto', share && !onPhone); // not awaited: the making screen follows the job from here
    success();
    // The hand-off from Home's countdown only when that is where this came from.
    router.replace({ pathname: '/making', params: { handoff: kind === 'daily' && params.from ? '1' : '' } });
  };
  // Consent skipped in onboarding is asked for here, in the same words, before anything leaves the phone. One alert at
  // a time: a quick second press would queue another, which iOS then shows over the making screen.
  const ask = () => {
    if (asking.current) return;
    asking.current = true;
    Alert.alert('One thing first', consentFor(way) ?? CONSENT, [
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
          const saved = await setMe(yes(way)).catch(() => false); // a throw must not leave the button dead
          asking.current = false;
          if (saved) return go();
          if (left.current) return;
          // Said here, where it was asked, and not again later on Home.
          clearError();
          fail();
          Alert.alert("Couldn't save that", 'Check your connection and try again.');
        },
      },
    ]);
  };

  // The first reel ever: how it is made is asked first, once (it was onboarding's question). Answered, the make goes on
  // from the same press, through the consent that way needs.
  const start = () => {
    if (!me.way) {
      picking.current = true;
      // Android has one way, our server (no on-phone maker): nothing to ask, the effect below goes on with it.
      if (Platform.OS === 'android') return void setMe({ way: 'server' });
      return router.push({ pathname: '/way', params: { first: '1' } });
    }
    consented(me, way) ? go() : ask();
  };
  useEffect(() => {
    if (!picking.current || !me.way) return;
    picking.current = false;
    start();
  }, [me.way]);

  return (
    <OnVideo>
      <View style={s.page}>
        <Backdrop genres={genres} pos={pos} y={area && area.y + Math.round(area.height * CENTRE)} />
        {/* The switch's words sit over the style's picture: a fade under them keeps them readable. */}
        {TESTER && <LinearGradient colors={[`${videoChrome.bg}00`, `${videoChrome.bg}E6`]} pointerEvents="none" style={s.scrim} />}
        <Animated.View style={[s.body, settle]}>
        <View style={[s.top, { marginTop: insets.top }]}>
          <Close />
          {!weekly && (
            <Press
              onPress={() => setReviewing(true)}
              accessibilityLabel={`${count(clips)} going in. Choose`}
              accessibilityHint="Choose which photos and videos go into your reel"
              style={s.review}
            >
              <Text variant="subhead" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.strong}>{count(clips)}</Text>
              <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.underline}>choose</Text>
            </Press>
          )}
        </View>
        <BigWords words={['pick', 'a', 'style.']} variant="displaySmall" style={s.title} />
        {kind === 'remake' && way !== 'phone' && (
          <Text variant="caption" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.line}>
            {remakes === null ? 'you can remake it twice a day.' : remakes ? `${remakes} ${remakes === 1 ? 'remake' : 'remakes'} left today.` : 'no remakes left today.'}
          </Text>
        )}
        <View
          style={s.wheel}
          onLayout={(e) => {
            const { y, height } = e.nativeEvent.layout;
            setArea((a) => (a?.y === y && a.height === height ? a : { y, height }));
          }}
        >
          {area && <Wheel genres={genres} pos={pos} height={area.height} at={at} onCentre={setAt} only={onPhone ? LOCAL_STYLES : undefined} />}
        </View>
        {none && (
          <Text variant="caption" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.line}>
            {noStyles ? "styles didn't load. trying again, or RUSHES picks one for you." : 'getting the styles.'}
          </Text>
        )}
        </Animated.View>
        {/* Best only: on the phone no clip leaves it to be kept. */}
        {TESTER && !onPhone && (
          <Animated.View style={[s.share, settle]}>
            <View style={s.grow}>
              <Text variant="subhead" maxFontSizeMultiplier={FIXED_MAX_SCALE}>let RUSHES keep these clips to improve the app</Text>
              <Text variant="caption" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>off by default. stop any time from the reel's notes.</Text>
            </View>
            <Switch
              value={share}
              onValueChange={setShare}
              trackColor={{ true: videoChrome.accent }}
              accessibilityLabel="Let RUSHES keep these clips to improve the app"
              accessibilityHint="Off by default. Stop any time from the reel's notes"
            />
          </Animated.View>
        )}
        <Animated.View style={[s.foot, { paddingBottom: foot }, grow]}>
          {/* Nothing going in: the way to put something in, not a dead button. */}
          {whyNot(way) ? (
            <Button title="Pick where it's made" onPress={() => router.push('/way')} accessibilityHint="This phone can't make reels the way you picked" />
          ) : !clips && !weekly ? (
            <Button title="Add clips" onPress={addFromRoll} accessibilityHint="Picks photos and videos from your camera roll for this reel" />
          ) : needsBest ? (
            <Button title={`${picked!.name} needs our server`} disabled onPress={() => {}} accessibilityHint="Made on your phone, only Recap and Roast can be picked" />
          ) : (
            <Button
              title={picked ? `Go with ${picked.name}` : 'Surprise me'}
              onPress={start}
              // A remake sends today's clips again too (the weekly reel's, the week's), so it needs them as much as the daily one.
              disabled={!clips || remakes === 0}
              accessibilityHint={picked ? 'Starts making your reel in this style' : 'RUSHES picks the style and starts making your reel'}
            />
          )}
        </Animated.View>
        <Grain />
        {!weekly && <Review open={reviewing} onClose={() => setReviewing(false)} />}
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
  top: { minHeight: TOP, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.side },
  close: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  // Padded out past the words, so the whole of "N clips review" is easy to hit; the negative margin keeps the edge.
  review: { minHeight: 44, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.m, marginRight: -space.m },
  strong: { fontWeight: '600' },
  underline: { textDecorationLine: 'underline' },
  title: { marginTop: space.m, paddingHorizontal: space.side },
  line: { marginTop: space.xs, paddingHorizontal: space.side },
  wheel: { flex: 1, marginTop: space.xs },
  scrim: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 240 },
  share: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.side, paddingTop: space.m },
  grow: { flex: 1 },
  foot: { paddingHorizontal: space.side, paddingTop: space.l },
});
