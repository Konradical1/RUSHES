import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { AccessibilityInfo, ActionSheetIOS, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { countdownPremiere, Scrim, type Insets } from '@/components/home/ReelPage';
import { ReelVideo, useFirstFrame } from '@/components/ReelVideo';
import { Avatar, BigWords, Button, Countdown, Text, useNow } from '@/components/ui';
import { ME_ID, sampleVideos, styleNames, styles } from '@/data/mock';
import { useStore } from '@/data/store';
import type { Clip, Reel } from '@/data/types';
import { success, tap } from '@/lib/feedback';
import { formatCountdown } from '@/lib/premiere';
import { DISPLAY_MAX_SCALE, FIXED_MAX_SCALE, motion, OnVideo, radius, space, type, useTheme, videoChrome } from '@/theme';

type Props = {
  height: number;
  insets: Insets;
  near: boolean;
  active: boolean;
  muted: boolean;
  onToggleMute: () => void;
  friendsBelow: boolean;
};

/** Page 1 of Home: your own day. Countdown with today's clips, nothing yet, or your reel after the premiere. */
export function DayPage({ height, insets, near, active, muted, onToggleMute, friendsBelow }: Props) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const { clips, demo, reels } = useStore();
  const now = new Date(useNow()); // "tonight's" or "tomorrow's" turns over at 21:00 and midnight with the countdown
  const premiere = countdownPremiere(now, demo);
  const myReel = demo.afterPremiere && demo.hasReelTonight ? reels.find((r) => r.userId === ME_ID && r.premiere === 'tonight') : undefined;

  if (myReel) return <MyReel reel={myReel} {...{ height, insets, near, active, muted, onToggleMute }} />;

  const pad = { height, backgroundColor: colors.bg, paddingTop: insets.top, paddingBottom: insets.bottom + space.l };
  const hint = friendsBelow && (
    <View style={s.hint} accessible accessibilityLabel={`Swipe up for ${demo.afterPremiere ? "tonight's" : "last night's"} reels`}>
      <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>
        {demo.afterPremiere ? "tonight's reels below" : "last night's reels below"}
      </Text>
      <SymbolView name="chevron.down" size={13} weight="semibold" tintColor={colors.textMuted} />
    </View>
  );

  // The countdown's ink fills the content width for the string it shows (Countdown's boxes: 0.66 em a digit, 0.3 a
  // colon, and a digit's ink starts about 0.065 em into its box), so it only resizes when the hours group comes or
  // goes. The hero (small line and countdown) stays under 30% of the page.
  const shown = formatCountdown(premiere.getTime() - now.getTime());
  const em = [...shown].reduce((w, ch) => w + (ch === ':' ? 0.3 : 0.66), 0) - 2 * 0.065;
  const smallLine = type.subhead.lineHeight * Math.min(fontScale, FIXED_MAX_SCALE) + space.xs;
  const scale = Math.min(fontScale, DISPLAY_MAX_SCALE); // Countdown scales its size by this itself
  const size = Math.floor(Math.min((width - 2 * space.side) / em, height * 0.3 - smallLine) / scale);
  const fs = size * scale;
  // A clip is (width - 36) / 2 wide and the plus half that, so the row shows the plus, one clip and half the next.
  // The strip gives up height (down to 140) before anything else does; tiles keep 9:16 by narrowing.
  const strip = { height: ((width - 36) / 2) * (16 / 9) };

  return (
    <View style={[s.page, pad]}>
      <TopBar />
      {/* TikTok Sans digits stand 0.29 em above the bottom of Countdown's 1 em line box; the hero ends on their baseline. */}
      <View style={[s.hero, { marginBottom: -0.29 * fs }]}>
        <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>
          {premiere.getDate() === now.getDate() ? "tonight's premiere in" : "tomorrow's premiere in"}
        </Text>
        <View style={{ marginLeft: -0.065 * fs }}>
          <Countdown to={premiere.getTime()} now={now.getTime()} size={size} />
        </View>
      </View>
      {/* Spare height sits here, so the strip and its label stay anchored above the hint. */}
      <View style={s.middle} />
      {/* Tiles take the strip's height (stretch) and their width from 9:16. */}
      {clips.length > 0 ? (
        <>
          <Text style={s.label} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
            {clips.length} {clips.length === 1 ? 'clip' : 'clips'} so far
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[s.strip, strip]} contentContainerStyle={s.row}>
            <PlusTile />
            {[...clips].reverse().map((c) => <ClipTile key={c.id} clip={c} />)}
          </ScrollView>
        </>
      ) : (
        // The words stand where the first clip will land.
        <View style={[s.strip, strip, s.row, s.empty]}>
          <PlusTile />
          <View style={s.emptyWords}>
            <BigWords words={['nothing', 'yet.']} variant="displayMedium" />
            <Text color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>film something. anything.</Text>
          </View>
        </View>
      )}
      {hint}
    </View>
  );
}

function TopBar() {
  const { colors } = useTheme();
  const { user } = useStore();
  const me = user(ME_ID)!; // always defined for ME_ID
  return (
    <View style={s.top}>
      <BigWords words={['rushes.']} variant="displaySmall" />
      <View style={s.topRight}>
        <View style={s.streak} accessible accessibilityLabel={`${me.streak} day streak`}>
          <SymbolView name="flame.fill" size={20} tintColor={colors.yellow} />
          <Text style={s.bold} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{me.streak}</Text>
        </View>
        <Pressable onPress={() => router.push('/profile')} accessibilityRole="button" accessibilityLabel="Profile" style={s.hit}>
          <Avatar user={me} size={36} />
        </Pressable>
      </View>
    </View>
  );
}

/** One of today's clips with the time it was shot. A video shows its first frame; until (or unless) that loads, the quiet surface. */
function ClipTile({ clip }: { clip: Clip }) {
  const { colors } = useTheme();
  const video = clip.kind === 'video';
  const frame = useFirstFrame(video ? clip.uri : null);
  const time = new Date(clip.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${video ? 'Video' : 'Photo'}, ${time}`}
      style={[s.tile, { backgroundColor: colors.surface, borderColor: colors.line }]}
    >
      <Image source={video ? (frame ?? null) : clip.uri} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} />
      <Scrim height={56} />
      <View style={s.stamp}>
        {video && <SymbolView name="play.fill" size={11} tintColor={videoChrome.text} />}
        <Text variant="caption" style={s.time} numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
          {time}
        </Text>
      </View>
    </View>
  );
}

function PlusTile() {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => router.navigate('/camera')}
      accessibilityRole="button"
      accessibilityLabel="Open camera"
      style={({ pressed }) => [s.tile, s.plus, { borderColor: colors.textMuted }, pressed && s.pressed]}
    >
      <SymbolView name="plus" size={26} weight="semibold" tintColor={colors.text} />
    </Pressable>
  );
}

type MyReelProps = Omit<Props, 'friendsBelow'> & { reel: Reel };

/** After the premiere: your reel plays full screen with Remake and Post. Remake swaps in another style's sample. */
function MyReel({ reel, height, insets, near, active, muted, onToggleMute }: MyReelProps) {
  const [style, setStyle] = useState(reel.style);
  const [posted, setPosted] = useState(false);
  const video = style === reel.style ? reel.video : sampleVideos[styles.indexOf(style) % sampleVideos.length];

  const remake = () =>
    ActionSheetIOS.showActionSheetWithOptions(
      { title: 'Remake in another style', options: [...styles.map((st) => styleNames[st]), 'Cancel'], cancelButtonIndex: styles.length },
      (i) => {
        if (i >= styles.length) return;
        tap();
        setStyle(styles[i]);
        setPosted(false);
      },
    );

  return (
    <OnVideo>
      <View style={[s.page, { height, backgroundColor: videoChrome.bg }]}>
        {near && <ReelVideo key={video} source={video} active={active} muted={muted} />}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onToggleMute}
          accessibilityRole="button"
          accessibilityLabel={`Your reel, sound ${muted ? 'off' : 'on'}`}
          accessibilityHint={`Turns sound ${muted ? 'on' : 'off'}`}
        />
        <Scrim from="top" height={insets.top + 96} />
        <Scrim height={Math.round(height * 0.4)} />
        <View pointerEvents="box-none" style={[s.overlay, { paddingTop: insets.top, paddingBottom: insets.bottom + space.l }]}>
          <TopBar />
          <View pointerEvents="none" style={s.middle} />
          {/* Remake rides on the title row, so the stack stays clear of the reel's burned-in captions. */}
          <View style={s.mine}>
            <View style={s.mineInfo}>
              <BigWords words={['your', 'reel.']} variant="displaySmall" />
              <Text variant="subhead" maxFontSizeMultiplier={FIXED_MAX_SCALE}>
                {styleNames[style]} · tonight
              </Text>
            </View>
            <Button variant="quiet" title="Remake" onPress={remake} accessibilityHint="Pick another style" style={s.remake} />
          </View>
          {posted ? (
            <Animated.View entering={FadeIn.duration(motion.fadeMs)} style={s.posted} accessible accessibilityLabel="Posted">
              <SymbolView name="checkmark.circle.fill" size={22} tintColor={videoChrome.text} />
              <Text style={s.bold} maxFontSizeMultiplier={FIXED_MAX_SCALE}>Posted</Text>
            </Animated.View>
          ) : (
            <Button
              title="Post"
              onPress={() => {
                success();
                setPosted(true);
                AccessibilityInfo.announceForAccessibility('Posted');
              }}
            />
          )}
        </View>
      </View>
    </OnVideo>
  );
}

const s = StyleSheet.create({
  page: { paddingHorizontal: space.side, overflow: 'hidden' },
  overlay: { ...StyleSheet.absoluteFill, paddingHorizontal: space.side },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 56 },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  streak: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  bold: { fontWeight: '600' },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  middle: { flex: 1 },
  hero: { marginTop: space.xl, gap: space.xs },
  label: { marginTop: space.xxl, marginBottom: space.m },
  strip: { flexGrow: 0, flexShrink: 1, minHeight: 140, marginHorizontal: -space.side }, // a ScrollView grows by default
  row: { paddingHorizontal: space.side, gap: space.s },
  empty: { flexDirection: 'row', marginTop: space.xxl },
  emptyWords: { flex: 1, justifyContent: 'center', gap: space.xs, paddingLeft: space.s },
  tile: { aspectRatio: 9 / 16, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  // An empty frame where the next clip goes.
  plus: { aspectRatio: 9 / 32, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  stamp: { position: 'absolute', left: space.s, right: space.s, bottom: space.s, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  time: { color: videoChrome.text, fontWeight: '600', flexShrink: 1 },
  pressed: { opacity: 0.6 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginTop: space.l, minHeight: 20 },
  mine: { flexDirection: 'row', alignItems: 'flex-end', gap: space.m, marginBottom: space.l },
  mineInfo: { flex: 1, gap: space.xs },
  // The label, not its 44 pt tap area, sits on the right margin and on the style line.
  remake: { marginRight: -space.m, marginBottom: -space.m },
  posted: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.s },
});
