import Animated from 'react-native-reanimated';
import { PullMascot, usePull } from '@/components/Pull';
import { useHeaderHeight } from 'expo-router/build/react-navigation/elements/index';
import { useGold } from '@/data/gold';
import { useLocalSearchParams } from 'expo-router';
import { GoldLink } from '@/components/gold/Shared';
import { GhostReels } from '@/components/Ghost';
import { Host, Picker, Text as SwiftText } from '@expo/ui/swift-ui';
import { pickerStyle, tag, tint } from '@expo/ui/swift-ui/modifiers';
import * as ImagePicker from 'expo-image-picker';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Children, useEffect, useState, type ReactNode } from 'react';
import { ActionSheetIOS, ActivityIndicator, Alert, AppState, Linking, Modal, Pressable, StyleSheet, Switch, View } from 'react-native';

import { Viewer, type Opened } from '@/components/board/Viewer';
import { Grain } from '@/components/film';
import { BestPhotos, Chip, ErrorLine, Heading, ProfileTop, ReelsWall, useStackedRows } from '@/components/friends/pieces';
import { Ringed, ringedSize, useMyBits } from '@/components/home/Shots';
import { Avatar, Press, Text } from '@/components/ui';
import { WAYS } from '@/components/onboarding/Way';
import { useBestShots, useVotingStyle, type VotingStyle } from '@/data/contest';
import { CONSENT, consented, consentFor, DEV_TOOLS, usePhoto, useReels, useStore, yes, type DevRun } from '@/data/store';
import type { Me } from '@/data/types';
import * as feedback from '@/lib/feedback';
import { stopDay } from '@/lib/make';
import { askNotifications, remindersOn, setReminders } from '@/lib/notify';
import { dayStart, isoDate, PREPARE_DAY, shiftDay, usernameProblem } from '@/lib/rules';
import { dark, defaultChannel, radius, space, useTheme, videoChrome } from '@/theme';

const PHOTO = 72; // your picture at the top, in pt
const PICK: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 };
const CONTACT = 'konrad@konradfischer.com'; // as in the Privacy Policy and Terms
// Onboarding's pages by their numbers (onboarding.tsx ORDER: 1 and 7 are gone).
const PAGES: [number, string][] = [[0, 'Three shots'], [2, 'The judge'], [3, 'The board'], [4, 'Age'], [5, 'Sign in'], [6, 'Username'], [8, 'Permissions']];
/** What turning on send as you go (rules.ts PREPARE_DAY) agrees to. The worker deletes what went ahead from 3 am the
 * day after it was taken (inbox_trash), used in a reel or not; nothing holds the upload to Wi-Fi. */
const SEND_AHEAD =
  "your reel is ready sooner: while the app is open, today's photos and short clips that go into your reel are sent ahead, so there's less to send when you tap. this can use mobile data. what's sent ahead is deleted from our server the day after it was taken, used in a reel or not. turn it off here any time.";
/** The pushes that can be turned off one by one (profile_private.push_off, which supabase/functions/push reads). */
const PUSHES = [
  { kind: 'request', label: 'Friend requests', hint: 'When someone wants to be your friend' },
  { kind: 'comment', label: 'Comments', hint: 'When someone comments on your reel' },
  { kind: 'nudge', label: 'Nudges', hint: 'When a friend nudges you to film' },
  { kind: 'reel', label: 'Reel ready', hint: "When your reel is made, or couldn't be" },
  { kind: 'crew', label: 'Crews and challenges', hint: 'When a friend challenges you, a Crew War starts, or your Crew’s Fourth Shot is on' },
];

export default function Profile() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const { me, setMe, setUsername, user, clips, genres, loaded, error, blocked, unblock, signOut, deleteAccount, devMake, refresh } = useStore();
  const reels = useReels();
  const [voting, setVoting] = useVotingStyle();
  const trophies = useBestShots(me.id);
  const [opened, setOpened] = useState<Opened | null>(null); // a best photo, big
  const [notif, setNotif] = useState<Notifications.NotificationPermissionsStatus | null>(null);
  const [reminders, setRemindersShown] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const header = useHeaderHeight();
  const gold = useGold();
  const pulling = usePull(() => Promise.all([refresh(), gold.reload()]));

  useEffect(() => {
    const check = () => {
      Notifications.getPermissionsAsync().then(setNotif, () => {});
    };
    check();
    remindersOn().then(setRemindersShown);
    const sub = AppState.addEventListener('change', (state) => state === 'active' && check());
    return () => sub.remove();
  }, []);

  // ponytail: the store keeps the last 14 days of reels, so the wall shows those; page older ones in when people ask
  const mine = reels.filter((r) => r.userId === me.id);
  const loading = !loaded && !error;


  const notifValue = !notif ? '' : notif.granted ? 'On' : notif.status === 'denied' ? 'Off' : 'Not set';
  const openNotifications = async () => {
    if (notif?.status !== 'undetermined') return Linking.openSettings();
    await askNotifications().catch(() => {}); // a refusal is an answer too; the row shows it
    setNotif(await Notifications.getPermissionsAsync());
  };

  // One push kind on or off: shows at once, and setMe puts it back if the server refuses.
  const pushOff = me.pushOff ?? [];
  const setPush = (kind: string, on: boolean) => {
    setMe({ pushOff: on ? pushOff.filter((k) => k !== kind) : [...pushOff, kind] });
  };
  const turnReminders = (on: boolean) => {
    setRemindersShown(on);
    setReminders(on).catch(() => setRemindersShown(!on));
  };

  // A native prompt with your name in it. A name in the wrong shape is caught here, the rest by the server; a refusal
  // says why and offers the prompt again with what was typed.
  const changeUsername = (typed = me.username) =>
    Alert.prompt(
      'Username',
      'You can change it once a month.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Save',
          onPress: async (value?: string) => {
            const name = (value ?? '').trim().toLowerCase();
            if (!name || name === me.username) return; // left empty or as it was: nothing to change
            const why = usernameProblem(name) ?? (await setUsername(name));
            if (!why) return feedback.success();
            Alert.alert("That didn't change", why, [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Try again', onPress: () => changeUsername(name) },
            ]);
          },
        },
      ],
      'plain-text',
      typed,
    );

  // Asked once, in plain words, before anything goes ahead; off stops sending at once and drops everything sent (make.ts
  // stopDay), before the server hears it, so nothing goes meanwhile.
  const sendAhead = (on: boolean) => {
    if (!on) {
      stopDay();
      setMe({ prepareAt: null });
      return;
    }
    Alert.alert('Send as you go?', SEND_AHEAD, [
      { text: 'Not now', style: 'cancel' },
      { text: 'Turn on', onPress: () => void setMe({ prepareAt: new Date().toISOString() }) },
    ]);
  };

  // The yes from onboarding ("one thing first.") can be taken back: nothing more goes to AI, and what was sent ahead is
  // dropped (Send as you go goes with it). Off is off for both yeses, photos and words about them. On again asks the same
  // question onboarding did, in the words of the way reels are made: words only's for words only (its own yes alone),
  // best's otherwise (on phone needs none, so a yes there is for best and the contest).
  const way = me.way ?? 'server';
  const photosToAi = (on: boolean) => {
    if (!on) {
      if (PREPARE_DAY) stopDay();
      setMe({
        aiConsentAt: null,
        ...(me.wordsConsentAt ? { wordsConsentAt: null } : {}), // only when set: a server without the column refuses it
        ...(PREPARE_DAY ? { prepareAt: null } : {}),
      });
      return;
    }
    Alert.alert('One thing first', consentFor(way) ?? CONSENT, [
      { text: 'Not now', style: 'cancel' },
      { text: 'I agree', onPress: () => void setMe(yes(way)) },
    ]);
  };
  // Words only sends words about the photos, not the photos: the row says so.
  const toAi = way === 'words' ? 'Words to AI' : 'Photos to AI';

  const pretend = (run: DevRun) =>
    devMake(run) ? router.push('/making') : Alert.alert('A reel is being made', 'Try again once it is done.');

  const confirmSignOut = () =>
    Alert.alert('Sign out?', 'Your reels stay in your account for when you sign back in.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', onPress: () => void signOut() },
    ]);

  // Asked twice, because nothing comes back after it.
  const confirmDelete = () =>
    Alert.alert('Delete your account?', `Your reels, comments, likes, friends and everything you uploaded are deleted.${gold.data.plan ? ' This doesn’t cancel your Gold subscription. Do that in Gold → Manage subscription first.' : ''}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Continue',
        style: 'destructive',
        onPress: () =>
          Alert.alert('Delete it for good?', "Your reels are deleted for good. There's no way to get them back.", [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Delete my account',
              style: 'destructive',
              onPress: async () => {
                setDeleting(true);
                // Done: the store signs out and the app goes back to the start, under this alert. Not done: say so here.
                if (await deleteAccount()) {
                  Alert.alert('Your account is deleted.', 'Your reels and everything in them are gone.');
                } else {
                  setDeleting(false);
                  Alert.alert("Your account wasn't deleted", 'Nothing was removed. Check your connection and try again.');
                }
              },
            },
          ]),
      },
    ]);

  return (
    // A fragment: the scroll view stays the screen's first child, and the grain lies over the whole screen.
    <>
    <Animated.ScrollView alwaysBounceVertical scrollEventThrottle={16} onScroll={pulling.onScroll}
      contentInsetAdjustmentBehavior="never"
      style={[{ backgroundColor: colors.bg }, pulling.held]}
      contentContainerStyle={[s.content, { paddingTop: header }]}
    >
      <View style={s.pad}>
        <ProfileTop
          photo={<PhotoButton />}
          user={me.id}
          name={me.username}
          streak={user(me.id)?.streak ?? 0}
          points={user(me.id)?.points ?? 0}
          house={!!user(me.id)?.house}
          badges={user(me.id)?.badges}
          trophies={trophies}
        />
        <GoldLink />
        <ErrorLine style={s.error} />
        <BestPhotos
          trophies={trophies}
          mine
          who={{ userId: me.id, username: me.username, color: user(me.id)?.color ?? defaultChannel, house: !!user(me.id)?.house, badges: user(me.id)?.badges }}
          onOpen={setOpened}
        />

        <Heading count={mine.length || undefined}>your reels</Heading>
        {mine.length ? (
          <ReelsWall reels={mine} />
        ) : loading ? <GhostReels /> : (
          <Text color="textMuted">No reels yet. Make one on Home and it lands here.</Text>
        )}

      </View>

      <View style={s.below}>
        <Group title="settings">
          <Row label="Username" chevron onPress={() => changeUsername()} hint="Change your username, once a month">
            <Text color="textMuted" maxFontSizeMultiplier={2.5}>
              {me.username}
            </Text>
          </Row>
          <View>
            <Row label="Save RUSHES pictures to camera roll">
              <Switch
                value={me.savePictures !== false}
                accessibilityLabel="Save RUSHES pictures to camera roll"
                accessibilityHint="When off, pictures stay available in RUSHES for seven days. Videos still save to Photos."
                onValueChange={(savePictures) => { void setMe({ savePictures }); }}
                trackColor={{ true: colors.accent }}
              />
            </Row>
            {me.savePictures === false && (
              <Text variant="caption" color="textMuted" style={{ paddingHorizontal: space.l, paddingBottom: space.m }}>
                RUSHES keeps new pictures for seven days for shots and reels. Videos still save to Photos.
              </Text>
            )}
          </View>
          <Row label="Style">
            <Host matchContents colorScheme={isDark ? 'dark' : 'light'} alignment="trailing">
              <Picker
                label="Style"
                // A saved style that is gone (no longer offered) shows as Surprise me, which is what making then does.
                selection={genres.some((g) => g.id === me.style) ? me.style : 'surprise'}
                onSelectionChange={(style: Me['style']) => setMe({ style })}
                modifiers={[pickerStyle('menu'), tint(colors.textMuted)]}
              >
                <SwiftText modifiers={[tag('surprise')]}>Surprise me</SwiftText>
                {genres.map((g) => (
                  <SwiftText key={g.id} modifiers={[tag(g.id)]}>
                    {g.name}
                  </SwiftText>
                ))}
              </Picker>
            </Host>
          </Row>
          {/* Both ways of voting are built until one is picked: one photo and 1 to 5 stars, or two photos and a tap. */}
          <Row label="Voting style">
            <Host matchContents colorScheme={isDark ? 'dark' : 'light'} alignment="trailing">
              <Picker
                label="Voting style"
                selection={voting}
                onSelectionChange={(style: VotingStyle) => setVoting(style)}
                modifiers={[pickerStyle('menu'), tint(colors.textMuted)]}
              >
                <SwiftText modifiers={[tag('stars')]}>Stars</SwiftText>
                <SwiftText modifiers={[tag('duel')]}>This or that</SwiftText>
              </Picker>
            </Host>
          </Row>
          <Row
            label="Notifications"
            chevron
            onPress={openNotifications}
            hint={notif?.status === 'undetermined' ? 'Asks to turn on notifications' : 'Opens Settings'}
          >
            <Text color="textMuted" maxFontSizeMultiplier={2.5}>
              {notifValue}
            </Text>
          </Row>
          <Row label="Where it's made" chevron onPress={() => router.push('/way')} hint="On our server, from words only, or on your phone">
            <Text color="textMuted">{WAYS[me.way ?? 'server'].name}</Text>
          </Row>
          <Row label={toAi}>
            <Switch
              value={way === 'words' ? consented(me, way) : !!me.aiConsentAt}
              onValueChange={photosToAi}
              accessibilityLabel={toAi}
              accessibilityHint={
                way === 'words' ? 'Lets RUSHES send words about your photos and videos to AI to write your reels'
                : way === 'phone' ? 'Lets the AI judge score your entries. Not needed for your reels while your phone makes them'
                : 'Lets the AI judge score your entries, and lets rushes send previews of your photos and videos to AI to make your reels'
              }
            />
          </Row>
          {PREPARE_DAY && way === 'server' && !!me.aiConsentAt && (
            <Row label="Send as you go">
              <Switch value={!!me.prepareAt} onValueChange={sendAhead} accessibilityLabel="Send as you go" accessibilityHint="Sends today's photos and short clips ahead, so your reel is ready sooner" />
            </Row>
          )}
          {/* The tutorial again, from its first card: this page closes and it starts on Home (components/Tutorial.tsx). */}
          <Row
            label="Replay tutorial"
            hint="Shows you round the app again"
            onPress={() => {
              router.dismissAll();
              setMe({ tutorial: 'due' });
            }}
          />
          <Row label="Privacy" chevron onPress={() => router.push('/privacy')} />
          <Row label="Terms" chevron onPress={() => router.push('/terms')} />
          <Row label="Contact us" chevron hint="Opens Mail" onPress={() => Linking.openURL(`mailto:${CONTACT}`).catch(() => Alert.alert('No mail app', `Write to ${CONTACT}.`))} />
        </Group>
        {notif?.status === 'denied' && (
          <Text variant="caption" color="textMuted" style={s.footer}>
            Notifications are off, so you won't hear today's three or the results. Tap Notifications to turn them on in Settings.
          </Text>
        )}

        {/* Which ones, once they are allowed. The push switches wait for the server's list (and hide on a server
            without it); the daily reminders are this phone's. */}
        {notif?.granted && (
          <Group title="notifications">
            {me.pushOff
              ? PUSHES.filter((p) => p.kind !== 'crew' || gold.enabled).map((p) => (
                  <Row key={p.kind} label={p.label}>
                    <Switch
                      value={!pushOff.includes(p.kind)}
                      onValueChange={(on) => setPush(p.kind, on)}
                      accessibilityLabel={p.label}
                      accessibilityHint={p.hint}
                    />
                  </Row>
                ))
              : null}
            <Row label="Daily reminders">
              <Switch
                value={reminders}
                onValueChange={turnReminders}
                accessibilityLabel="Daily reminders"
                accessibilityHint="Today's three at 9 am, and Daily Replay at 9 pm New York time"
              />
            </Row>
          </Group>
        )}

        {blocked.length > 0 && (
          <Group title="blocked">
            {blocked.map((u) => (
              <Row key={u.id} label={u.username} lead={<Avatar user={u} size={32} />}>
                <Chip title="Unblock" accessibilityLabel={`Unblock ${u.username}`} onPress={() => unblock(u.id)} />
              </Row>
            ))}
          </Group>
        )}

        {DEV_TOOLS && (
          <Group title="dev">
            {/* The contest with made-up players and local scores (data/contest-dev.ts): nothing is sent. */}
            <Row label="Pretend contest">
              <Switch
                value={!!me.devContest}
                onValueChange={(on) => void setMe({ devContest: on })}
                accessibilityLabel="Pretend contest"
                accessibilityHint="Home and the Board show made-up players, and entries are scored on this phone"
              />
            </Row>
            <Row label="Replay onboarding" onPress={() => setMe({ onboarded: false, onboardingPage: 0, replay: true, firstSeen: false })} />
            <Row
              label="Onboarding from page…"
              chevron
              onPress={() =>
                Alert.alert('Start onboarding at', 'Signed in, Sign in and Username step on to the next page.', [
                  ...PAGES.map(([page, name], i) => ({ text: `${i + 1}. ${name}`, onPress: () => setMe({ onboarded: false, onboardingPage: page, replay: true, firstSeen: false }) })),
                  { text: 'Cancel', style: 'cancel' as const },
                ])
              }
            />
            <Row
              label="Home shows…"
              chevron
              onPress={() =>
                Alert.alert('Home shows', "Moves Home's clock and hides today's reel, so the make page shows. Making a reel is real.", [
                  { text: 'Countdown (3 pm)', onPress: () => setMe({ devHome: 'countdown' }) },
                  { text: 'Last hour (8:40 pm)', onPress: () => setMe({ devHome: 'hour' }) },
                  { text: 'Turn to 9 (8:59:50 pm)', onPress: () => setMe({ devHome: 'nine' }) },
                  { text: 'Ready to make (9:30 pm)', onPress: () => setMe({ devHome: 'ready' }) },
                  { text: 'Real time', onPress: () => setMe({ devHome: undefined }) },
                  { text: 'Cancel', style: 'cancel' as const },
                ])
              }
            >
              <Text color="textMuted" maxFontSizeMultiplier={2.5}>
                {me.devHome ?? 'real'}
              </Text>
            </Row>
            <Row
              label="Reel day…"
              chevron
              onPress={() =>
                Alert.alert('Reel day', "Home shows that day's camera roll alone, and its reel is filed on that day. Making a reel is real, and days before yesterday need the dev flag on your account.", [
                  { text: 'Today', onPress: () => setMe({ devDay: undefined }) },
                  ...[1, 2, 3, 4, 5, 6].map((back) => {
                    const day = shiftDay(isoDate(new Date()), -back);
                    const text = new Date(dayStart(day)).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
                    return { text, onPress: () => setMe({ devDay: day }) };
                  }),
                  { text: 'Cancel', style: 'cancel' as const },
                ])
              }
            >
              <Text color="textMuted" maxFontSizeMultiplier={2.5}>
                {me.devDay ?? 'today'}
              </Text>
            </Row>
            <Row
              label="Making screen…"
              chevron
              onPress={() =>
                Alert.alert('Making screen', 'A pretend reel on a timer, so the steps can be watched. Nothing is sent.', [
                  { text: 'Normal (40 s)', onPress: () => pretend('normal') },
                  { text: 'Instant (done at once)', onPress: () => pretend('instant') },
                  { text: 'Slow (100 s, says 40)', onPress: () => pretend('slow') },
                  { text: 'Fails (15 s in)', onPress: () => pretend('fail') },
                  { text: 'Cancel', style: 'cancel' as const },
                ])
              }
            />
            <Row
              label="Play a game…"
              chevron
              onPress={() =>
                Alert.alert('Play a game', undefined, [
                  { text: 'Cut it', onPress: () => router.push({ pathname: '/game', params: { which: 'cut' } }) },
                  { text: 'Keep rolling', onPress: () => router.push({ pathname: '/game', params: { which: 'roll' } }) },
                  { text: 'Cancel', style: 'cancel' as const },
                ])
              }
            />
            <Row label="Background upload" chevron onPress={() => router.push('/background-upload')} />
          </Group>
        )}

        <Group title="account">
          <Row label="Sign out" hint="Asks first" onPress={confirmSignOut} />
          <Row
            label={deleting ? 'Deleting your account…' : 'Delete account'}
            destructive
            hint="Asks twice. Your reels are deleted for good."
            onPress={deleting ? undefined : confirmDelete}
          />
        </Group>
      </View>
    </Animated.ScrollView>
    <PullMascot {...pulling} top={header} />
    <Grain />
    {opened && (
      <Modal visible transparent animationType="none" onRequestClose={() => setOpened(null)}>
        <Viewer opened={opened} onClosed={() => setOpened(null)} />
      </Modal>
    )}
    </>
  );
}

/**
 * Your picture, first thing on Profile, with a small orange badge (a plus with none yet, a pencil once there is one).
 * Tap it to choose one from Photos (cropped square), take one, or remove it. Home's avatar opens this page, so a
 * picture is two taps from anywhere.
 */
function PhotoButton() {
  const { editPicture } = useLocalSearchParams<{ editPicture?: string }>();
  const { me, user, setPhoto } = useStore();
  const { colors } = useTheme();
  const has = !!usePhoto(me.id);
  const [busy, setBusy] = useState(false);
  const bits = useMyBits();

  const use = async (pick: () => Promise<ImagePicker.ImagePickerResult | null>) => {
    try {
      const got = await pick();
      if (!got || got.canceled || !got.assets[0]) return;
      setBusy(true);
      await setPhoto(got.assets[0].uri); // a failure lands in the error line above the reels
    } catch {
      Alert.alert("That didn't open", 'Try again, or pick a picture from Photos.'); // e.g. no camera on the simulator
    } finally {
      setBusy(false);
    }
  };
  const takeOne = async () => {
    const { granted, canAskAgain } = await ImagePicker.requestCameraPermissionsAsync();
    if (granted) return ImagePicker.launchCameraAsync({ ...PICK, cameraType: ImagePicker.CameraType.front });
    if (!canAskAgain) {
      Alert.alert('Camera is off for RUSHES', 'Turn it on in Settings to take a picture.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Open Settings', onPress: () => Linking.openSettings() },
      ]);
    }
    return null;
  };
  const press = () => {
    const options = ['Choose from Photos', 'Take a picture', ...(has ? ['Remove picture'] : []), 'Cancel'];
    ActionSheetIOS.showActionSheetWithOptions(
      { title: 'Profile picture', options, cancelButtonIndex: options.length - 1, destructiveButtonIndex: has ? 2 : undefined },
      (i) => {
        if (i === 0) use(() => ImagePicker.launchImageLibraryAsync(PICK));
        else if (i === 1) use(takeOne);
        else if (i === 2 && has) {
          setBusy(true);
          setPhoto(null).finally(() => setBusy(false));
        }
      },
    );
  };

  useEffect(() => {
    if (editPicture) {
      const timer = setTimeout(press, 450);
      return () => clearTimeout(timer);
    }
  }, [editPicture]);
  return (
    <Press
      onPress={press}
      disabled={busy}
      accessibilityLabel={has ? 'Profile picture' : 'Add a profile picture'}
      accessibilityHint={has ? 'Change or remove your picture' : 'Choose one from Photos or take one'}
    >
      <Ringed user={{ id: me.id, username: me.username, color: user(me.id)?.color ?? dark.textMuted }} bits={bits} size={PHOTO} />
      {busy && <ActivityIndicator color={videoChrome.text} style={[StyleSheet.absoluteFill, s.photoBusy]} />}
      <View style={[s.badge, { backgroundColor: colors.accent, borderColor: colors.bg }]}>
        <SymbolView name={has ? 'pencil' : 'plus'} size={14} weight="semibold" tintColor={colors.onAccent} />
      </View>
    </Press>
  );
}

/** A native-looking grouped list: a caps label, then plain rows on one surface block with hairlines between. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={s.group}>
      <Text variant="label" color="textMuted" accessibilityRole="header" style={s.groupTitle}>
        {title.toUpperCase()}
      </Text>
      <View style={[s.card, { backgroundColor: colors.surface }]}>
        {Children.toArray(children).map((child, i) => (
          <View key={i}>
            {i > 0 && <View style={[s.hairline, { backgroundColor: colors.line }]} />}
            {child}
          </View>
        ))}
      </View>
    </View>
  );
}

type RowProps = {
  label: string;
  lead?: ReactNode;
  chevron?: boolean;
  destructive?: boolean;
  onPress?: () => void;
  hint?: string;
  children?: ReactNode;
};

/** Label, then its value or control; at accessibility sizes the value goes under the label. */
function Row({ label, lead, chevron, destructive, onPress, hint, children }: RowProps) {
  const { colors } = useTheme();
  const stacked = useStackedRows();
  const content = (
    <>
        <View style={[s.rowBody, stacked && s.stacked]}>
          <View style={s.rowMain}>
            {lead}
            {/* Capped just below AX5 so "Notifications" stays one word next to its chevron. */}
            <Text maxFontSizeMultiplier={2.5} color={destructive ? 'red' : 'text'} style={s.rowLabel}>
              {label}
            </Text>
          </View>
          {children && <View style={s.trail}>{children}</View>}
        </View>
        {chevron && (
          <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={colors.textMuted} accessibilityElementsHidden />
        )}
    </>
  );
  if (!onPress) return <View style={s.row}>{content}</View>;
  return (
    // A list row lights up under the finger, as system rows do, instead of shrinking like a button.
    <Pressable
      onPress={onPress}
      onPressIn={feedback.tap}
      accessibilityRole="button"
      accessibilityHint={hint}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.line }]}
    >
      {content}
    </Pressable>
  );
}

const s = StyleSheet.create({
  content: { paddingBottom: space.xxl },
  pad: { paddingHorizontal: space.side },
  photoBusy: { borderRadius: ringedSize(PHOTO) / 2, backgroundColor: `${videoChrome.bg}59` },
  badge: {
    position: 'absolute', right: -2, bottom: -2, width: 30, height: 30, borderRadius: 15, borderWidth: 3,
    alignItems: 'center', justifyContent: 'center',
  },
  error: { marginTop: space.l },
  below: { paddingHorizontal: space.side },
  group: { marginTop: space.xl },
  groupTitle: { paddingHorizontal: space.l, marginBottom: space.s },
  card: { borderRadius: radius.card, overflow: 'hidden' },
  hairline: { height: StyleSheet.hairlineWidth, marginLeft: space.l },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 52, paddingHorizontal: space.l, paddingVertical: space.s },
  rowBody: { flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.m },
  stacked: { flexDirection: 'column', alignItems: 'flex-start', gap: space.xs, paddingVertical: space.xs },
  rowMain: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: space.m },
  rowLabel: { flexShrink: 1 },
  trail: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  footer: { paddingHorizontal: space.l, marginTop: space.s },
});
