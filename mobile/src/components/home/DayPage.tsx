import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { type VideoThumbnail } from 'expo-video';
import { useRef, useState } from 'react';
import { ActionSheetIOS, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';

import { countdownPremiere, Scrim, type Insets } from '@/components/home/ReelPage';
import { ReelVideo, useFirstFrame } from '@/components/ReelVideo';
import { Avatar, BigWords, Button, Countdown, Text, useNow } from '@/components/ui';
import { ME_ID, sampleVideos, styleNames, styles } from '@/data/mock';
import { useStore } from '@/data/store';
import type { Clip, Reel } from '@/data/types';
import { success, tap } from '@/lib/feedback';
import { DISPLAY_MAX_SCALE, FIXED_MAX_SCALE, OnVideo, radius, space, useTheme, videoChrome } from '@/theme';

// Width of "00:00:00" in em, from Countdown's fixed boxes: six digits at 0.66 and two colons at 0.3.
const COUNTDOWN_EM = 6 * 0.66 + 2 * 0.3;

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

  if (clips.length === 0) {
    return (
      <View style={[s.page, pad]}>
        <TopBar />
        <View style={s.middle}>
          <BigWords words={['nothing', 'yet.']} />
          <Text color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>film something. anything.</Text>
          <View style={s.emptyPlus}>
            <PlusTile />
          </View>
        </View>
        {hint}
      </View>
    );
  }

  const countdownSize = Math.floor((width - 2 * space.side) / (COUNTDOWN_EM * Math.min(fontScale, DISPLAY_MAX_SCALE)));
  return (
    <View style={[s.page, pad]}>
      <TopBar />
      <View style={s.middle}>
        <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>
          {premiere.getDate() === now.getDate() ? "tonight's premiere in" : "tomorrow's premiere in"}
        </Text>
        <Countdown to={premiere.getTime()} size={countdownSize} />
      </View>
      <Text style={s.clipCount} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
        {clips.length} {clips.length === 1 ? 'clip' : 'clips'} so far
      </Text>
      <ClipRow clips={clips} />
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

function ClipRow({ clips }: { clips: Clip[] }) {
  const row = useRef<ScrollViewInstance>(null);
  return (
    <ScrollView
      ref={row}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={s.rowBleed}
      contentContainerStyle={s.row}
      onContentSizeChange={() => row.current?.scrollToEnd({ animated: false })}
    >
      {clips.map((c) => (c.kind === 'video' ? <VideoThumb key={c.id} uri={c.uri} /> : <Thumb key={c.id} source={c.uri} />))}
      <PlusTile />
    </ScrollView>
  );
}

function Thumb({ source, video = false }: { source: string | VideoThumbnail | null; video?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[s.tile, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} />
      {video && <SymbolView name="play.fill" size={12} tintColor={videoChrome.text} style={s.play} />}
    </View>
  );
}

/** A video clip's first frame; the tile keeps its quiet placeholder colour until (or unless) it loads. */
function VideoThumb({ uri }: { uri: string }) {
  return <Thumb source={useFirstFrame(uri) ?? null} video />;
}

function PlusTile() {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => router.navigate('/camera')}
      accessibilityRole="button"
      accessibilityLabel="Open camera"
      style={({ pressed }) => [s.tile, s.plus, { borderColor: colors.line, backgroundColor: colors.surface }, pressed && s.pressed]}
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
        <Scrim height={Math.round(height * 0.45)} />
        <View pointerEvents="box-none" style={[s.overlay, { paddingTop: insets.top, paddingBottom: insets.bottom + space.l }]}>
          <TopBar />
          <View pointerEvents="none" style={s.middle} />
          <View style={s.mineInfo}>
            <BigWords words={['your', 'reel.']} variant="displaySmall" />
            <Text variant="subhead" maxFontSizeMultiplier={FIXED_MAX_SCALE}>
              {styleNames[style]} · tonight
            </Text>
          </View>
          <Button variant="quiet" title="Remake" onPress={remake} accessibilityHint="Pick another style" />
          <Button
            title={posted ? 'Posted' : 'Post'}
            disabled={posted}
            onPress={() => {
              success();
              setPosted(true);
            }}
          />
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
  middle: { flex: 1, justifyContent: 'center', gap: space.s },
  clipCount: { marginBottom: space.m },
  emptyPlus: { marginTop: space.l, flexDirection: 'row' },
  rowBleed: { marginHorizontal: -space.side, flexGrow: 0 },
  row: { paddingHorizontal: space.side, gap: space.s },
  tile: { width: 64, height: 112, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  plus: { alignItems: 'center', justifyContent: 'center' },
  play: { position: 'absolute', left: space.s, bottom: space.s, width: 12, height: 12 },
  pressed: { opacity: 0.6 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginTop: space.xl, minHeight: 20 },
  mineInfo: { gap: space.xs, marginBottom: space.s },
});
