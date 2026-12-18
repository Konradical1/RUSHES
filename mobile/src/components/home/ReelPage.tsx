import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import type { VideoPlayer } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Alert, DeviceEventEmitter, Linking, Platform, StyleSheet, View, type StyleProp, type ViewStyle,
} from 'react-native';
import { GestureDetector, useTapGesture } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, interpolate, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Shade, StyleTag } from '@/components/film';
import { GlassButton } from '@/components/Glass';
import { reportOrBlock } from '@/components/home/moderation';
import { AddFriends, PostButton, PostStamp, usePost } from '@/components/home/Post';
import { ReelVideo } from '@/components/ReelVideo';
import { prompt, showSheet } from '@/components/Sheet';
import { SymbolView, type SymbolName } from '@/components/Symbol';
import { Avatar, Press, SAVED_TO, Text } from '@/components/ui';
import { CAPTION_MAX, DEV_TOOLS, useStore } from '@/data/store';
import type { Reel } from '@/data/types';
import { select, success, tap } from '@/lib/feedback';
import { REEL_FILE } from '@/lib/roll';
// Pages are exactly one window tall and never scroll, so their text stops growing at FIXED_MAX_SCALE.
import { FIXED_MAX_SCALE, OnVideo, radius, space, videoChrome } from '@/theme';
import { isTestFlight } from '../../../modules/photos';

export type Insets = { top: number; bottom: number };

/** The line under "not here." wherever a reel is missing. */
export const REEL_GONE = "this reel isn't here. it was taken down, or you reported it or blocked who made it.";
/** Said on a reel whose video didn't load, as a pill to tap. */
export const NOT_LOADED = "this reel didn't load. tap to try again.";

/**
 * Beta-tester tools (the "how was it?" card, notes pinned to moments, keeping a make's clips) show only in dev builds,
 * and in TestFlight builds made with EXPO_PUBLIC_DEV_TOOLS=1. App Review also runs a build with a sandbox receipt, so
 * isTestFlight() alone would show them to the reviewer: the build sent for review is made without that flag.
 */
export const TESTER = __DEV__ || (DEV_TOOLS && isTestFlight());

/** "today", "yesterday", or "Nov 28": the day a reel is of (YYYY-MM-DD). */
export function dayLabel(day: string) {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const ago = Math.round((new Date().setHours(0, 0, 0, 0) - date.getTime()) / 86_400_000); // rounded: a DST day is 23 or 25 hours
  return ago === 0 ? 'today' : ago === 1 ? 'yesterday' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** The notes sheet asks the reel under it to go to a note's second: DeviceEventEmitter.emit(SEEK, { reelId, at }). */
export const SEEK = 'rushes.seek';

const ASKED = 'rushes.asked'; // reels whose "how was it?" card has come up, on this phone
/** True the first time it is asked for a reel on this phone: the "how was it?" card comes up once per reel. */
async function firstAsk(reelId: string) {
  try {
    const asked: string[] = JSON.parse((await AsyncStorage.getItem(ASKED)) ?? '[]');
    if (asked.includes(reelId)) return false;
    await AsyncStorage.setItem(ASKED, JSON.stringify([...asked, reelId].slice(-500)));
    return true;
  } catch {
    return false; // never worth a second card
  }
}

const SAVED_MS = 2500; // how long "saved to Photos." stays

/**
 * Your own reel's actions, the same on Home and on the reel screen: `share` (the share sheet), and `open`, the one "…"
 * sheet: Post or Unpost, Edit caption, Save to Photos, for testers Add a note, and Delete reel. `gone`: after a delete
 * (the reel screen goes back; Home shows your day again by itself).
 * `busy`: what is running (downloading the reel, or deleting it); `saved`: show "saved to Photos." (<Pill>).
 */
export function useOwnReel(reel: Reel, post: () => void, note?: () => void, gone?: () => void) {
  const { roll, unpostReel, setCaption, deleteReel } = useStore();
  const [busy, setBusy] = useState<'share' | 'save' | 'delete' | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), SAVED_MS);
    return () => clearTimeout(t);
  }, [saved]);

  // The share sheet and Photos both need the video as a file on the phone: it is downloaded, then handed on. One at a time.
  const withFile = async (what: 'share' | 'save', then: (file: File) => Promise<unknown>) => {
    if (busy) return false;
    if (!reel.videoUrl) {
      Alert.alert('This reel is still loading', 'Try again in a moment.');
      return false;
    }
    setBusy(what);
    try {
      // Named for its day, which the share sheet shows. Overwritten each time: a remake keeps the reel and changes the video.
      // A reel made on this phone is copied, never handed on itself: the copy is the one deleted after sharing.
      const named = new File(Paths.cache, `${REEL_FILE}${reel.day}.mp4`);
      const file = reel.videoUrl.startsWith('file:')
        ? (new File(reel.videoUrl).copySync(named, { overwrite: true }), named)
        : await File.downloadFileAsync(reel.videoUrl, named, { idempotent: true });
      await then(file);
      return true;
    } catch {
      Alert.alert(what === 'share' ? "Couldn't share this reel" : "Couldn't save this reel", 'Check your connection and try again.');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const share = () =>
    withFile('share', async (file) => {
      await Sharing.shareAsync(file.uri, { mimeType: 'video/mp4', UTI: 'public.mpeg-4' });
      // iOS's sheet is done with it. Android's is done before the app picked there may have read it, so there it stays,
      // as after Save, till the next share or save of that day writes over it.
      if (Platform.OS !== 'android' && file.exists) file.delete();
    });

  // Saved reels stay out of the roll (lib/roll saveReel, load), so tomorrow's reel isn't made of this one.
  const save = async () => {
    // Android saves to the gallery with no access asked (Android 11 on; app.config.js), whatever the roll may read.
    const access = Platform.OS === 'android' ? 'all' : roll.access === 'undetermined' ? await roll.askAccess() : roll.access;
    if (access === 'none') {
      return Alert.alert("RUSHES can't save to Photos", 'Turn on Photos access in Settings, then try again.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Open Settings', onPress: () => Linking.openSettings(), isPreferred: true },
      ]);
    }
    if (!(await withFile('save', (file) => roll.saveReel(file.uri)))) return;
    success();
    setSaved(true);
    AccessibilityInfo.announceForAccessibility(`Saved to ${SAVED_TO}.`);
  };

  const unpost = () => {
    select();
    unpostReel(reel.id); // shows at once; the store puts it back and says why if the server refuses
    AccessibilityInfo.announceForAccessibility('Unposted. Only you can see it.');
  };

  // The line under the reel, the engine's to start with. Shows at once; the store puts it back and says why if refused.
  const caption = () =>
    prompt(
      'Edit caption',
      `Up to ${CAPTION_MAX} characters. Leave it empty for none.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Save', isPreferred: true, onPress: (text) => setCaption(reel.id, text ?? '') },
      ],
      reel.title ?? '',
    );

  // Not shown until the server agrees: the video goes first, and that can fail.
  const remove = () => {
    // A done daily job still counts toward the day's limit (create_job), and the streak counts a day with a daily reel or a shot. A reel made
    // on phone had no job: another can be made (store.tsx deleteReel).
    const daily = reel.kind === 'daily' && reel.way !== 'phone' ? " You can't make another reel of this day, and it can break your streak." : '';
    Alert.alert('Delete this reel?', `It's gone for everyone, with its likes and comments.${daily}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setBusy('delete');
          const done = await deleteReel(reel.id);
          setBusy(null);
          if (!done) return; // the store says why
          AccessibilityInfo.announceForAccessibility('Reel deleted.');
          gone?.();
        },
      },
    ]);
  };

  const open = () => {
    if (busy === 'delete') return;
    const items: [string, () => unknown][] = [
      reel.postedAt === null ? ['Post', post] : ['Unpost', unpost],
      ['Edit caption', caption],
      [`Save to ${SAVED_TO}`, save],
      ...(TESTER && note ? [['Add a note', note] as [string, () => unknown]] : []),
      ['Delete reel', remove],
    ];
    showSheet(
      { options: [...items.map(([title]) => title), 'Cancel'], cancelButtonIndex: items.length, destructiveButtonIndex: items.length - 1 },
      (i) => items[i]?.[1](),
    );
  };

  return { busy, saved, share, open };
}

/**
 * Your own reel's notes (testers): `video` is the player to hand to its ReelVideo; `note` pins a note to the second the
 * reel is at and waits there while it is written; a note tapped in the sheet plays the reel from its second.
 */
export function useNote(reel: Reel, mine: boolean) {
  const video = useRef<VideoPlayer>(null);
  useEffect(() => {
    if (!mine) return;
    const sub = DeviceEventEmitter.addListener(SEEK, (e: { reelId: string; at: number }) => {
      if (e.reelId === reel.id && video.current) video.current.currentTime = e.at;
    });
    return () => sub.remove();
  }, [mine, reel.id]);
  const note = () => {
    const p = video.current;
    const at = p ? Math.round(p.currentTime * 10) / 10 : 0;
    p?.pause();
    router.push(`/notes/${reel.id}?at=${at}`);
  };
  return { video, note };
}

/**
 * A reel whose video didn't load (its link ran out, no connection, a load that failed): it asks for a new link once by
 * itself, then `failed` says to show <Pill text={NOT_LOADED} onPress={retry} />. Hand `onError` to its ReelVideo.
 */
export function useLoad(reel: Reel) {
  const { loaded, error, reloadReel } = useStore();
  const [bad, setBad] = useState<string | null>(null); // the link that failed
  const asked = useRef(false);
  const onError = () => {
    setBad(reel.videoUrl);
    if (asked.current) return;
    asked.current = true;
    reloadReel(reel.id);
  };
  // No link yet and the store says something failed: the links didn't come.
  const failed = reel.videoUrl ? bad === reel.videoUrl : loaded && !!error;
  return { onError, failed, retry: () => reloadReel(reel.id) };
}

/** The store's last failure in plain words, on a dark pill that reads over anything. A tap puts it away. */
export function Problem({ style }: { style?: StyleProp<ViewStyle> }) {
  const { error, clearError } = useStore();
  useEffect(() => {
    if (error) AccessibilityInfo.announceForAccessibility(error);
  }, [error]);
  if (!error) return null;
  return (
    <Press onPress={clearError} accessibilityLabel={error} accessibilityHint="Dismisses this message" style={[s.problem, style]}>
      <Text variant="subhead" style={s.problemText} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{error}</Text>
      <SymbolView name="xmark" size={12} weight="bold" tintColor={videoChrome.text} />
    </Press>
  );
}

/** One line on a dark pill in the middle of a reel: "saved to Photos.", or with `onPress` one to tap. Over the page's tap layer. */
export function Pill({ text, onPress }: { text: string; onPress?: () => void }) {
  const words = <Text variant="subhead" style={s.problemText} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{text}</Text>;
  return onPress ? (
    <Press onPress={onPress} accessibilityLabel={text} style={s.pill}>{words}</Press>
  ) : (
    <Animated.View entering={FadeIn} exiting={FadeOut} pointerEvents="none" style={s.pill}>{words}</Animated.View>
  );
}

/**
 * The heart and the comments, each with its count: the top of the rail on every reel, and on your own posted one on Home.
 * The heart likes; its count opens the comments, which say who liked it.
 */
export function Reactions({ reel }: { reel: Reel }) {
  const { toggleLike } = useStore();
  const comments = () => router.push(`/comments/${reel.id}`);
  const likes = `${reel.likes} ${reel.likes === 1 ? 'like' : 'likes'}`;
  return (
    <>
      <Action
        icon={reel.likedByMe ? 'heart.fill' : 'heart'}
        tint={reel.likedByMe ? videoChrome.red : undefined}
        count={reel.likes}
        label={`Like, ${likes}`}
        selected={reel.likedByMe}
        onPress={() => toggleLike(reel.id)}
        onCount={comments}
        countLabel={`${likes}, who liked it`}
      />
      <Action icon="bubble.right.fill" count={reel.comments.length} label={`Comments, ${reel.comments.length}`} onPress={comments} />
    </>
  );
}

/** The first comment, who said it straight after. A tap opens the comments. Where Reactions are. */
export function FirstComment({ reel }: { reel: Reel }) {
  const { user } = useStore();
  const first = reel.comments.at(0);
  if (!first) return null;
  const commenter = user(first.userId)?.username ?? 'someone';
  return (
    // One run of text, who said it straight after: kept short, it stays under the band where the reels burn in their
    // captions (down to about 76% of the frame on the recap hook).
    <Press onPress={() => router.push(`/comments/${reel.id}`)} accessibilityLabel={`${commenter} says: ${first.text}`} accessibilityHint="Opens the comments" style={s.quote}>
      <Text variant="subhead" style={s.quoteText} numberOfLines={2} maxFontSizeMultiplier={1.3}>
        {first.text}<Text variant="subhead" style={s.commenter}>{`  ${commenter}`}</Text>
      </Text>
    </Press>
  );
}

/**
 * Your own posted reel: "seen by 3.", and a tap lists who. Nothing until a friend has watched it, and nothing where the
 * server can't say (Reel.seenBy absent: reel_views not there yet).
 */
export function SeenBy({ reel }: { reel: Reel }) {
  const { user } = useStore();
  if (reel.postedAt === null || !reel.seenBy?.length) return null;
  const names = reel.seenBy.map((id) => user(id)?.username ?? 'someone');
  return (
    <Press
      onPress={() => Alert.alert(`Seen by ${names.length}`, names.join('\n'))}
      accessibilityLabel={`Seen by ${names.length}`}
      accessibilityHint="Lists who watched it"
      style={s.quote}
    >
      <Text variant="subhead" style={s.meta} numberOfLines={1} maxFontSizeMultiplier={1.3}>{`seen by ${names.length}.`}</Text>
    </Press>
  );
}

/** The music licence asks for the credit wherever the reel plays. Two lines at most: a long one wraps clear of the rail. */
export function MusicCredit({ credit }: { credit: string }) {
  return (
    <View accessible accessibilityLabel={`Music: ${credit}`} style={s.credit}>
      <SymbolView name="music.note" size={12} tintColor={META} style={s.note} />
      <Text variant="caption" style={[s.meta, s.shrink]} numberOfLines={2} maxFontSizeMultiplier={1.3}>{credit}</Text>
    </View>
  );
}

type Props = {
  reel: Reel;
  height: number;
  insets: Insets;
  near: boolean; // mount the player (the visible page and its neighbours); every other page is its poster
  active: boolean; // the visible page
  muted: boolean;
  onToggleMute: () => void;
  onGone?: () => void; // after you report the reel or block who made it (the reel screen goes back)
};

const DOUBLE_MS = 300;
// The heart lands inside 200 ms; the rest is it fading, which holds nothing up and restarts on the next double tap.
const BURST_MS = 450;
const BURST = 96;
const SEEN_S = 2; // played this far, a friend's reel counts as seen

/** One posted reel, full bleed: tap for sound, double-tap to like, the first comment, actions on the right. */
export function ReelPage({ reel, height, insets, near, active, muted, onToggleMute, onGone }: Props) {
  const { me, user, genre, toggleLike, block, report, markSeen } = useStore();
  const reduced = useReducedMotion();
  const author = user(reel.userId);
  const name = author?.username ?? 'someone';
  const mine = reel.userId === me.id;
  // Your own reel not posted yet (any kind): Post, the most obvious thing on it. Stays (posted) for the rest of the visit.
  const p = usePost(reel);
  const posting = mine && p.offer;
  const { video, note } = useNote(reel, mine);
  const own = useOwnReel(reel, p.post, note, onGone);
  const load = useLoad(reel);
  // A friend's reel that has played SEEN_S seconds is seen, for its author's "seen by" (the store sends it once).
  useEffect(() => {
    if (mine || !active || !reel.videoUrl) return;
    const t = setInterval(() => {
      if ((video.current?.currentTime ?? 0) < SEEN_S) return;
      clearInterval(t);
      markSeen(reel.id);
    }, 500);
    return () => clearInterval(t);
  }, [mine, active, reel.id, reel.videoUrl]);
  const [ended, setEnded] = useState(false);
  const lastTap = useSharedValue(0);
  const heart = useSharedValue(1); // how far the burst has run; 1 is over
  const heartX = useSharedValue(0);
  const heartY = useSharedValue(0);

  // Sound answers the first tap at once. If a second one follows, it takes the toggle back and likes instead.
  const onTap = (second: boolean) => {
    tap();
    onToggleMute();
    if (second && !reel.likedByMe) toggleLike(reel.id);
  };
  const taps = useTapGesture({
    onActivate: (e) => {
      const now = Date.now();
      const second = now - lastTap.get() < DOUBLE_MS;
      lastTap.set(second ? 0 : now);
      if (second) {
        heartX.set(e.x);
        heartY.set(e.y);
        heart.set(0);
        heart.set(withTiming(1, { duration: BURST_MS, reduceMotion: ReduceMotion.Never }));
      }
      scheduleOnRN(onTap, second);
    },
  });
  // With Reduce Motion the heart only fades in and out.
  const burst = useAnimatedStyle(() => ({
    opacity: interpolate(heart.get(), [0, 0.1, 0.6, 1], [0, 1, 1, 0]),
    transform: [
      { translateX: heartX.get() - BURST / 2 },
      { translateY: heartY.get() - BURST / 2 },
      { scale: reduced ? 1 : interpolate(heart.get(), [0, 0.3, 0.45, 1], [0.6, 1.2, 1, 1.05]) },
    ],
  }));

  // Your own reel, watched to the end: "how was it?" comes up once, for testers, and never over Post: once the reel is
  // posted, the next full watch asks.
  const watched = () => {
    setEnded(true);
    if (TESTER && p.posted) firstAsk(reel.id).then((first) => first && router.push(`/notes/${reel.id}?ask=1`));
  };
  const more = () =>
    reportOrBlock(
      'reel',
      name,
      () => {
        block(reel.userId);
        onGone?.();
      },
      (reason) => {
        report({ userId: reel.userId, reelId: reel.id, reason });
        onGone?.();
      },
    );

  return (
    <OnVideo>
      <View style={[s.page, { height }]}>
        {/* The poster is always under the player, so a page is never blank while the video loads. */}
        {!!reel.posterUrl && <Image source={reel.posterUrl} style={StyleSheet.absoluteFill} contentFit="cover" />}
        {near && !!reel.videoUrl && (
          <ReelVideo
            ref={video} source={reel.videoUrl} poster={reel.posterUrl} active={active} muted={muted} failed={null}
            onError={load.onError} onEnd={mine ? watched : undefined}
          />
        )}
        {!reel.videoUrl && !load.failed && <Text variant="subhead" style={s.loading}>loading this reel.</Text>}
        {/* The status bar, the pill and a back button read on bright footage. */}
        <Shade from="top" height={insets.top + 96} />
        <Shade height="45%" />
        <GestureDetector gesture={taps}>
          <View
            style={StyleSheet.absoluteFill}
            accessible
            accessibilityRole="button"
            accessibilityLabel={`${name}'s reel, sound ${muted ? 'off' : 'on'}`}
            accessibilityHint={`Turns sound ${muted ? 'on' : 'off'}`}
            onAccessibilityTap={onToggleMute}
          />
        </GestureDetector>
        {load.failed && <Pill text={NOT_LOADED} onPress={load.retry} />}
        {own.saved && <Pill text={`saved to ${SAVED_TO}.`} />}
        <Animated.View pointerEvents="none" style={[s.burst, burst]}>
          <SymbolView name="heart.fill" size={BURST} tintColor={videoChrome.red} />
        </Animated.View>
        {posting && <PostStamp p={p} style={s.stampAt} />}
        {/* Sound sits up top, level with the pill (and the back button, on glass like it): the reels' burned-in
            captions fill the middle band of the frame (about 42-54% of its height), so the column below stays short
            enough to start under it. */}
        <View style={[s.sound, { top: insets.top + space.xs }]}>
          <GlassButton icon={muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'} label={muted ? 'Turn sound on' : 'Turn sound off'} onPress={onToggleMute} />
        </View>
        <View pointerEvents="box-none" style={[s.chrome, { paddingBottom: insets.bottom + space.l }]}>
          <View pointerEvents="box-none" style={s.grow}>
            <FirstComment reel={reel} />
            <Press
              onPress={() => router.push(mine ? '/profile' : `/user/${reel.userId}`)}
              accessibilityLabel={`${name}${reel.title ? `, ${reel.title}` : ''}, ${genre(reel.style).name} style, ${dayLabel(reel.day)}`}
              accessibilityHint={mine ? 'Opens your profile' : 'Opens their page'}
              style={s.byline}
            >
              {author && <Avatar user={author} size={40} />}
              <View style={s.who}>
                <Text style={s.name} numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{name}</Text>
                {!!reel.title && <Text variant="subhead" style={s.meta} numberOfLines={1} maxFontSizeMultiplier={1.3}>{reel.title}</Text>}
                <View style={s.tagRow}>
                  <StyleTag id={reel.style} />
                  <Text variant="subhead" style={s.meta} numberOfLines={1} maxFontSizeMultiplier={1.3}>{dayLabel(reel.day)}</Text>
                </View>
              </View>
            </Press>
            {!!reel.musicCredit && <MusicCredit credit={reel.musicCredit} />}
            {mine && <SeenBy reel={reel} />}
            {posting && (
              <PostButton p={p} ended={ended} style={s.post}>
                {p.alone && <AddFriends />}
              </PostButton>
            )}
          </View>
          <View style={s.actions}>
            <Reactions reel={reel} />
            {/* Saving and sharing the video file are for your own reels only: a friend's stays theirs. */}
            {mine ? (
              <>
                <Action icon="square.and.arrow.up" label="Share" busy={own.busy === 'share'} onPress={own.share} />
                <Action icon="ellipsis" label="More for your reel" busy={own.busy === 'save' || own.busy === 'delete'} onPress={own.open} />
              </>
            ) : (
              <Action icon="ellipsis" label="Report or block" onPress={more} />
            )}
          </View>
        </View>
      </View>
    </OnVideo>
  );
}

type ActionProps = {
  icon: SymbolName; label: string; onPress: () => void; count?: number; tint?: string; selected?: boolean; busy?: boolean;
  onCount?: () => void; countLabel?: string;
};

/**
 * One step of the rail. It shrinks under the finger at once (Press), and a changed icon is swapped by the symbol itself.
 * `busy`: a spinner in the icon's place while what it started is still running (a download). `onCount`: the count is a
 * button of its own under the icon (`countLabel`), in the same 64 pt step.
 */
export function Action({ icon, label, onPress, count, tint = videoChrome.text, selected, busy, onCount, countLabel }: ActionProps) {
  const number = count !== undefined && (
    // Capped lower than the other lines: at 1.5x a count fills its 64 pt step and reads as the next icon's.
    // The number is in the button's label too.
    <Text variant="caption" style={s.count} maxFontSizeMultiplier={1.2}>
      {count}
    </Text>
  );
  const button = (
    <Press
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityState={selected === undefined && !busy ? undefined : { selected, busy }}
      style={onCount ? s.actionTop : s.action}
    >
      {busy ? (
        <ActivityIndicator color={videoChrome.text} style={s.spin} />
      ) : Platform.OS === 'ios' ? (
        <Image source={`sf:${icon}`} tintColor={tint} transition={SWAP} style={s.icon} />
      ) : (
        // expo-image's sf: source is iOS only.
        <SymbolView name={icon} size={30} tintColor={tint} />
      )}
      {!onCount && number}
    </Press>
  );
  if (!onCount) return button;
  return (
    <View style={s.step}>
      {button}
      <Press onPress={onCount} accessibilityLabel={countLabel} style={s.countPress}>
        {number}
      </Press>
    </View>
  );
}

const SWAP = { effect: 'sf:replace', duration: 140 } as const;
// On video a second line is cream at 80%, never the muted grey, which goes grey on grey over footage.
const META = `${videoChrome.text}CC`;

const s = StyleSheet.create({
  page: { backgroundColor: videoChrome.bg, overflow: 'hidden' },
  chrome: { ...StyleSheet.absoluteFill, flexDirection: 'row', alignItems: 'flex-end', paddingLeft: space.side, paddingRight: space.s, gap: space.m },
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  loading: { position: 'absolute', top: '48%', left: 0, right: 0, textAlign: 'center', color: META },
  quote: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  quoteText: { fontWeight: '600' },
  commenter: { fontWeight: '400', color: META },
  byline: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: space.m, minHeight: 44, paddingBottom: space.xs },
  who: { flexShrink: 1, gap: 2 },
  name: { fontWeight: '600' },
  tagRow: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  meta: { color: META },
  credit: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs },
  note: { marginTop: 3 }, // level with the caption's first line
  // The empty foot of the last step hangs into the bottom margin, so the last icon lines up with the avatar.
  actions: { alignItems: 'center', marginBottom: -space.l },
  // Its middle over the rail's.
  sound: { position: 'absolute', right: space.s },
  // No shadow: the bottom shade already sits behind this column, and a shadow on a clear view is slow to draw.
  // Every action is one 64 pt step with its icon at the same height, count or not, so the icons sit evenly spaced.
  action: { width: 52, height: 64, alignItems: 'center', paddingTop: space.s },
  // The same step split in two: the icon above, its count below, each a button.
  step: { width: 52, height: 64 },
  actionTop: { alignItems: 'center', paddingTop: space.s },
  countPress: { flex: 1, alignItems: 'center' },
  icon: { width: 30, height: 30, fontSize: 28 },
  spin: { width: 30, height: 30 },
  count: { fontWeight: '600', marginTop: 2 },
  burst: { position: 'absolute', left: 0, top: 0, width: BURST, height: BURST },
  post: { marginTop: space.s },
  // Clear of the sound button above and of the rail below it, on the upper side of the captions' band.
  stampAt: { position: 'absolute', right: space.xxl, top: '26%' },
  problem: {
    flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44, paddingHorizontal: space.m, paddingVertical: space.s,
    borderRadius: radius.card, backgroundColor: `${videoChrome.bg}E6`,
  },
  problemText: { flexShrink: 1, color: videoChrome.text },
  pill: {
    position: 'absolute', top: '46%', alignSelf: 'center', minHeight: 44, justifyContent: 'center', marginHorizontal: space.side,
    paddingHorizontal: space.l, paddingVertical: space.s, borderRadius: radius.pill, backgroundColor: `${videoChrome.bg}E6`,
  },
});
