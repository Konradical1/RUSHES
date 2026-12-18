// Where a reel is made (asked at the first reel, and Profile > Where it's made; app/way.tsx): one picture of your
// phone and our server, and the three ways as rows under it. Each way has its own places for the two and its own
// four-step loop of what moves between them; the line under the picture says each step as it plays.
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { CLIPS } from '@/components/onboarding/Pictures';
import { SymbolView } from '@/components/Symbol';
import { Press, Text } from '@/components/ui';
import type { Way } from '@/data/types';
import { capital, whyNot } from '@/lib/localreel';
import { motion, radius, space, useTheme, videoChrome } from '@/theme';

type Copy = { name: string; line: string; steps: [string, string, string, string] };

/**
 * The three ways, in the order of the rows, each named by where the reel is made. `line` is its row's sentence: what
 * leaves your phone, how it looks, how long it takes. One this phone can't make a reel by (localreel.ts whyNot: not in this
 * build, or not on this phone) shows, but can't be chosen, and says why. Every sentence here is a promise: keep it true
 * to docs/legal/privacy.md and to what the maker does.
 */
export const WAYS: Record<Way, Copy> = {
  server: {
    name: 'Our server',
    line: 'Your photos and videos go to our server. The best looking. A few minutes.',
    steps: ['Your picks go up.', 'Our server watches them and writes your reel.', 'Your reel comes back.', 'Our copies are deleted.'],
  },
  words: {
    name: 'Words only',
    line: 'Your phone describes each one, and only those words go to our server. Good looking. About a minute.',
    steps: ['Your phone looks at each one.', 'Only a few words go up.', 'The story comes back.', 'Your phone makes the reel.'],
  },
  phone: {
    name: 'Your phone',
    line: 'No photo or video leaves your phone, only the words your reel says. The plainest. Half a minute.',
    steps: ['Your phone looks at each one.', 'It picks the moments and writes the story.', 'It makes the reel right here.', 'No photo or video left your phone.'],
  },
};
const ORDER: Way[] = ['server', 'words', 'phone'];
// What the phone writes about the demo clips (Pictures.tsx CLIPS).
const NOTES = ['dog asleep', 'pancakes', 'feet on a desk'];

const ROWS = 310; // the step's line and three rows of a name over two lines
const STEP_MS = 2000;
const MOVE_MS = 850;
const PLACE_MS = 300; // the phone and the server taking a way's places: started by a tap
const PHONE = { w: 58, h: 100 };
const TILE = { w: 40, h: 26, pitch: 30 };
const CHIP = { w: 96, h: 22 };
const REEL = { w: 36, h: 52 };
const PAGE = { w: 32, h: 40 };
const PC = { w: 64, h: 56 };
const BADGE = 26;
const LABEL = { w: 120, h: 18 };

// Where the two stand, as parts of the picture's width and height, and how big. On the phone there is no server.
const PLACES: Record<Way, { phone: [number, number, number]; pc: [number, number, number] }> = {
  server: { phone: [0.17, 0.5, 1], pc: [0.82, 0.36, 1] },
  words: { phone: [0.2, 0.46, 1.15], pc: [0.85, 0.66, 0.72] },
  phone: { phone: [0.5, 0.52, 1.15], pc: [1.3, 0.3, 0.72] },
};

// A sprite's box is at the picture's top left; this puts its centre at (x, y). Always the same four transforms, so
// one pose can turn into another.
const pose = (box: { w: number; h: number }, x: number, y: number, scale = 1, opacity = 1, rotate = 0) => ({
  width: box.w,
  height: box.h,
  opacity,
  transform: [{ translateX: x - box.w / 2 }, { translateY: y - box.h / 2 }, { scale }, { rotate: `${rotate}deg` }],
});
// Outside StyleSheet.create, whose types do not know Reanimated's transition props. Opacity is quick, so a thing that
// sets off is seen the whole way.
const BOTH: ('transform' | 'opacity')[] = ['transform', 'opacity'];
const move = (delay = 0) =>
  ({ transitionProperty: BOTH, transitionDuration: [MOVE_MS, 180], transitionDelay: delay, transitionTimingFunction: motion.easeCss });
const place = { transitionProperty: BOTH, transitionDuration: PLACE_MS, transitionTimingFunction: motion.easeCss };

/**
 * `onlyCan`: leave out the ways this phone can't make a reel by (the first ask), where Profile shows them and says why.
 * Android always leaves them out: it has no on-phone maker, so only our server is there.
 */
type Props = { w: number; h: number; way: Way; onPick: (way: Way) => void; onlyCan?: boolean };

/** The picture, the step being played in words, and the three ways as rows. Fills the room it is given. */
export function WayPicture({ w, h, way, onPick, onlyCan }: Props) {
  const { colors } = useTheme();
  // The step of the loop, kept with the way it belongs to: a new way starts at rest (-1) in the same render.
  const [at, setAt] = useState({ way, step: -1 });
  const step = at.way === way ? at.step : -1;
  useEffect(() => {
    let n = -1;
    let tick: ReturnType<typeof setInterval> | undefined;
    setAt({ way, step: n });
    const next = () => setAt({ way, step: (n = (n + 1) % 4) });
    // Once the two have taken their places.
    const start = setTimeout(() => {
      next();
      tick = setInterval(next, STEP_MS);
    }, PLACE_MS + 80);
    return () => {
      clearTimeout(start);
      clearInterval(tick);
    };
  }, [way]);

  const copy = WAYS[way];
  const W = w - space.side * 2;
  const H = Math.max(140, h - ROWS); // the picture: what the step's line and the three rows leave
  const u = Math.min(1.6, H / 190, W / 260); // everything in the picture grows with its room
  const [px, py, pk] = PLACES[way].phone;
  const [cx, cy, ck] = PLACES[way].pc;
  const P = { x: px * W, y: py * H, k: pk * u };
  const C = { x: cx * W, y: cy * H, k: ck * u };
  const home = (i: number) => P.y + (i - 1) * TILE.pitch * P.k;
  const busy = (way === 'server' || way === 'words') && step === 1; // the server at work

  return (
    <View style={s.room}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${copy.name}. ${copy.steps.join(' ')}`}
        style={{ width: W, height: H }}
      >
        {/* The way between the two: the middle half of the line from one to the other. */}
        {way !== 'phone' && (
          <View
            key={`path${way}`}
            style={[
              s.sprite, { backgroundColor: colors.textMuted },
              pose({ w: Math.hypot(C.x - P.x, C.y - P.y) * 0.48, h: 2 }, (P.x + C.x) / 2, (P.y + C.y) / 2, 1, 0.5, (Math.atan2(C.y - P.y, C.x - P.x) * 180) / Math.PI),
            ]}
          />
        )}

        {/* On the phone: the ring that closes round it. */}
        {way === 'phone' && (
          <Animated.View
            key="ring"
            style={[s.sprite, s.ring, { borderColor: colors.accent }, move(), pose({ w: PHONE.h * 1.32, h: PHONE.h * 1.32 }, P.x, P.y, step === 3 ? P.k : P.k * 1.25, step === 3 ? 1 : 0)]}
          />
        )}

        {/* Our server. */}
        <Animated.View style={[s.sprite, s.centre, place, pose(PC, C.x, C.y, C.k * (busy ? 1.14 : 1), way === 'phone' ? 0 : 1)]}>
          <SymbolView name="server.rack" size={52} tintColor={busy ? colors.accent : colors.text} />
        </Animated.View>
        <Animated.View style={[s.sprite, s.centre, place, pose(LABEL, C.x, C.y + (PC.h * C.k) / 2 + 12, 1, way === 'phone' ? 0 : 1)]}>
          <Text variant="caption" color="textMuted" maxFontSizeMultiplier={1.2}>Our server</Text>
        </Animated.View>

        {/* Your phone, with your picks in it. They never leave it: what goes up is a copy, or words. */}
        <Animated.View style={[s.sprite, s.phone, { borderColor: colors.text, backgroundColor: colors.bg }, place, pose(PHONE, P.x, P.y, P.k)]}>
          {CLIPS.slice(0, 3).map((source, i) => {
            const stacked = way === 'phone' && step >= 1;
            return (
              <Animated.View
                key={i}
                style={[move(i * 90), { transform: [{ translateY: stacked ? (1 - i) * TILE.pitch : 0 }, { scale: stacked ? 0.9 : 1 }, { rotate: `${stacked ? (i - 1) * 9 : 0}deg` }] }]}
              >
                <Image source={source} style={s.tile} contentFit="cover" />
              </Animated.View>
            );
          })}
        </Animated.View>
        <Animated.View style={[s.sprite, s.centre, place, pose(LABEL, P.x, P.y + (PHONE.h * P.k) / 2 + 12)]}>
          <Text variant="caption" color="textMuted" maxFontSizeMultiplier={1.2}>Your phone</Text>
        </Animated.View>

        {/* Best: copies of the picks go up, and our copies are deleted at the end. */}
        {way === 'server' &&
          CLIPS.slice(0, 3).map((source, i) => (
            <Animated.View
              key={`copy${i}`}
              style={[s.sprite, move(step === 0 ? i * 140 : 0), step === 0 ? pose(TILE, C.x, C.y, C.k * 0.8) : step === 1 ? pose(TILE, C.x, C.y, 0.3, 0) : pose(TILE, P.x, home(i), P.k, 0)]}
            >
              <Image source={source} style={s.tile} contentFit="cover" />
            </Animated.View>
          ))}
        {way === 'server' && (
          <Animated.View
            key="gone"
            style={[s.sprite, s.centre, s.badge, { backgroundColor: colors.surface, borderColor: colors.line }, move(), pose({ w: BADGE, h: BADGE }, C.x + 30 * C.k, C.y - 30 * C.k, step === 3 ? u : 0.4, step === 3 ? 1 : 0)]}
          >
            <SymbolView name="trash.fill" size={13} tintColor={colors.text} />
          </Animated.View>
        )}

        {/* Words only and on phone: the phone looks at each pick. */}
        {way !== 'server' && (
          <Animated.View
            key={`scan${way}`}
            style={[
              s.sprite, s.scan, { backgroundColor: colors.accent }, move(),
              pose({ w: PHONE.w * P.k - 6, h: 3 }, P.x, P.y + (step === 0 || step === 1 ? 44 : -44) * P.k, 1, step === 0 ? 1 : 0),
            ]}
          />
        )}

        {/* Words only: a few words about each pick go up, and the story comes back. */}
        {way === 'words' &&
          NOTES.map((note, i) => {
            const beside = P.x + (PHONE.w * P.k) / 2 + 10 + (CHIP.w * u) / 2;
            return (
              <Animated.View
                key={`note${i}`}
                style={[
                  s.sprite, s.centre, s.chip, { backgroundColor: colors.text },
                  move(step === 0 ? 250 + i * 280 : step === 1 ? i * 160 : 0),
                  step === 0 ? pose(CHIP, beside, home(i), u) : step === 1 ? pose(CHIP, C.x, C.y, 0.7 * u) : step === 2 ? pose(CHIP, C.x, C.y, 0.3, 0) : pose(CHIP, beside, home(i), 0.5, 0),
                ]}
              >
                <Text variant="caption" allowFontScaling={false} numberOfLines={1} style={{ color: colors.bg }}>{note}</Text>
              </Animated.View>
            );
          })}
        {way === 'words' && (
          <Animated.View
            key="story"
            style={[s.sprite, s.page, { backgroundColor: colors.text }, move(), step === 1 ? pose(PAGE, C.x, C.y, 0.6, 0) : pose(PAGE, P.x, P.y, P.k, step === 2 ? 1 : 0)]}
          >
            {[1, 0.8, 1, 0.6].map((len, i) => (
              <View key={i} style={[s.rule, { backgroundColor: colors.bg, width: `${len * 100}%` }]} />
            ))}
          </Animated.View>
        )}

        {/* The reel: it comes back from our server, or is made on the phone. */}
        <Animated.View
          key={`reel${way}`}
          style={[
            s.sprite, s.reel, { borderColor: colors.text }, move(),
            way === 'server'
              ? step === 1 ? pose(REEL, C.x, C.y, 0.6, 0) : pose(REEL, P.x, P.y, step >= 2 ? P.k : P.k * 0.6, step >= 2 ? 1 : 0)
              : pose(REEL, P.x, P.y, (way === 'words' ? step === 3 : step >= 2) ? P.k : P.k * 0.6, (way === 'words' ? step === 3 : step >= 2) ? 1 : 0),
          ]}
        >
          <Image source={CLIPS[0]} style={StyleSheet.absoluteFill} contentFit="cover" />
          <SymbolView name="play.fill" size={14} tintColor={videoChrome.text} />
        </Animated.View>

        {/* On the phone: nothing left it. */}
        {way === 'phone' && (
          <Animated.View
            key="lock"
            style={[s.sprite, s.centre, s.badge, { backgroundColor: colors.accent, borderColor: colors.accent }, move(120), pose({ w: BADGE, h: BADGE }, P.x, P.y - PHONE.h * 0.66 * P.k, step === 3 ? u : 0.4, step === 3 ? 1 : 0)]}
          >
            <SymbolView name="lock.fill" size={13} tintColor={colors.onAccent} />
          </Animated.View>
        )}
      </View>

      {/* The step being played, in words. */}
      <Text variant="subhead" maxFontSizeMultiplier={1.3} accessibilityElementsHidden style={s.step}>
        {copy.steps[Math.max(0, step)]}
      </Text>

      {/* The three ways: plain rows with a hairline between, the chosen one ticked in orange. One this phone can't
          make reels by says why first. */}
      <View accessibilityRole="radiogroup" style={{ width: W }}>
        {ORDER.filter((id) => (!onlyCan && Platform.OS === 'ios') || !whyNot(id)).map((id, i) => {
          const no = whyNot(id);
          const on = id === way;
          return (
            <Press
              key={id}
              onPress={() => onPick(id)}
              accessibilityRole="radio"
              accessibilityLabel={WAYS[id].name}
              accessibilityHint={no ? `${capital(no)}. ${WAYS[id].line}` : WAYS[id].line}
              accessibilityState={{ selected: on }}
              style={[
                s.row,
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
                // Our server is the one to pick: a faint orange wash behind its row.
                id === 'server' && [s.pick, { backgroundColor: `${colors.accent}1F` }],
              ]}
            >
              <View style={s.rowWords}>
                <Text variant="button" maxFontSizeMultiplier={1.2}>{WAYS[id].name}</Text>
                <Text variant="caption" color="textMuted" maxFontSizeMultiplier={1.2}>
                  {no && <Text variant="caption" maxFontSizeMultiplier={1.2} style={s.strong}>{capital(no)}. </Text>}
                  {WAYS[id].line}
                </Text>
              </View>
              <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={24} tintColor={on ? colors.accent : colors.textMuted} />
            </Press>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  room: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: space.s },
  sprite: { position: 'absolute', left: 0, top: 0 },
  centre: { alignItems: 'center', justifyContent: 'center' },
  ring: { borderWidth: 2, borderRadius: radius.pill },
  phone: { borderWidth: 2, borderRadius: radius.tile, alignItems: 'center', justifyContent: 'center', gap: TILE.pitch - TILE.h },
  tile: { width: TILE.w, height: TILE.h, borderRadius: 4 },
  badge: { borderRadius: BADGE / 2, borderWidth: StyleSheet.hairlineWidth },
  scan: { borderRadius: 1.5 },
  chip: { borderRadius: radius.pill },
  page: { borderRadius: 4, padding: 6, gap: 5, justifyContent: 'center' },
  rule: { height: 3, borderRadius: 1.5 },
  reel: { borderWidth: 2, borderRadius: 6, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  step: { textAlign: 'center', minHeight: 40, marginTop: space.s, paddingHorizontal: space.side },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m },
  rowWords: { flex: 1, gap: space.xs },
  pick: { marginHorizontal: -space.s, paddingHorizontal: space.s, borderRadius: radius.tile },
  strong: { fontWeight: '600' },
});
