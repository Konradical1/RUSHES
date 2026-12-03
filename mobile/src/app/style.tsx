import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Grain } from '@/components/film';
import { Review } from '@/components/style/Review';
import { Backdrop, CENTRE, Wheel } from '@/components/style/Wheel';
import { BigWords, Button, Press, Text } from '@/components/ui';
import { CONSENT, useStore } from '@/data/store';
import { success } from '@/lib/feedback';
import { MAX_ITEMS } from '@/lib/make';
import { pickItems } from '@/lib/rules';
import { FIXED_MAX_SCALE, OnVideo, radius, space, useTheme, videoChrome } from '@/theme';

const TOP = 48;

/**
 * Pick a style, before every make: the style names as a wheel of big words, the centred one picked, its picture dimmed
 * behind. It always opens on "surprise me." with nothing picked, which lets the server choose ('auto'). The button
 * starts the make (asking for AI consent first if it was skipped) and hands over to the making screen without waiting.
 * Params: kind 'daily' (default) or 'remake'.
 */
export default function StyleScreen() {
  const params = useLocalSearchParams<{ kind?: string }>();
  const kind = params.kind === 'remake' ? 'remake' : 'daily';
  const { genres, roll, me, setMe, makeReel } = useStore();
  const insets = useSafeAreaInsets();
  const pos = useSharedValue(0); // the wheel's scroll, in lines
  const [at, setAt] = useState(0); // the centred line: 0 is surprise me
  const [area, setArea] = useState<{ y: number; height: number } | null>(null);
  const [reviewing, setReviewing] = useState(false);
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
  const clips = pickItems(roll.items, MAX_ITEMS).length;

  const go = () => {
    if (gone.current || left.current) return; // one make per visit, however fast the button is pressed again
    gone.current = true;
    makeReel(kind, picked?.id ?? 'auto'); // not awaited: the making screen follows the job from here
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
        <View style={[s.foot, { paddingBottom: insets.bottom || space.xl }]}>
          <Button
            title={picked ? `Go with ${picked.name}` : 'Surprise me'}
            onPress={me.aiConsentAt ? go : ask}
            // A remake sends today's clips again too, so it needs them as much as the daily one.
            disabled={!clips}
            accessibilityHint={picked ? 'Starts making your reel in this style' : 'RUSHES picks the style and starts making your reel'}
          />
        </View>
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
  top: { height: TOP, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.side },
  close: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  review: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space.s },
  // At large text on a narrow phone it wraps beside the close button instead of running off the edge.
  note: { flexShrink: 1, marginLeft: space.m, textAlign: 'right' },
  strong: { fontWeight: '600' },
  underline: { textDecorationLine: 'underline' },
  title: { marginTop: space.m, paddingHorizontal: space.side },
  wheel: { flex: 1, marginTop: space.xs },
  foot: { paddingHorizontal: space.side, paddingTop: space.l },
});
