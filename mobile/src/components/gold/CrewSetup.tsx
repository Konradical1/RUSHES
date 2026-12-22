import { Image } from 'expo-image';
import Photos from '../../../modules/photos';
import { router, useIsFocused } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, ScrollView, Share, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { GhostRows } from '@/components/Ghost';
import { Avatar, Button, Press, Text } from '@/components/ui';
import { reportOrBlock } from '@/components/home/moderation';
import { directory, reportGold, uploadCover, useGold, type Crew, type Listing } from '@/data/gold';
import { useContest } from '@/data/contest';
import { useStore } from '@/data/store';
import { fonts, space, useTheme } from '@/theme';
import { Artwork, illustrations, photographs, chooseImage, cropBanner, Shade, useMedia } from './CrewArt';
import { Action, confirm, Field, Hero, kit, playerCount, Shortcuts, showBoard, useAgree, visit } from './CrewKit';
import { Name, Switcher, ui } from './Shared';

/** A Crew's name and banner are seen by everyone, so anyone can report them. */
const reportCrew = (id: string, name: string, done?: () => void) =>
  reportOrBlock('Crew', name, null, (reason) =>
    void reportGold('crew', id, reason).then(done, () => Alert.alert('Couldn’t send that', 'Check your connection and try again.')));

export function CrewList({ active }: { active?: Crew }) {
  const { data, selectCrew } = useGold();
  const { me } = useStore();
  const { colors } = useTheme();
  const links = useMedia(data.crews.map((c) => c.cover));
  if (!active) return <Directory />;
  return (
    <>
      <View>
        <Hero title="Your Crews" />
        {data.crews.map((c) => (
          <Press
            key={c.id}
            accessibilityState={{ selected: c.id === active.id }}
            onPress={() => {
              selectCrew(c.id);
              showBoard();
            }}
            style={[kit.listRow, { borderColor: colors.line }]}
          >
            <View style={kit.thumbnail}>
              <Artwork item={c} links={links} />
            </View>
            <View style={[ui.grow, { gap: 5 }]}>
              <Text variant="title" style={s.name} numberOfLines={1}>
                {c.name}
              </Text>
              <Text variant="subhead" color="textMuted" style={s.note}>
                {me.id === c.host ? 'Host' : 'Member'} · {playerCount(c.members.length)}
              </Text>
            </View>
            {c.wars.some((w) => w.incoming && !w.accepted) && (
              <SymbolView name="flag.2.crossed.fill" size={18} tintColor={colors.accent} />
            )}
            {active.id === c.id && <SymbolView name="checkmark.circle.fill" size={24} tintColor={colors.accent} />}
          </Press>
        ))}
      </View>
      <View>
        <Shortcuts crew={active} />
        <Action
          icon="magnifyingglass"
          title="Find a Crew"
          note="Browse public and private Crews"
          press={() => visit('search')}
        />
        {active.host === me.id && (
          <Action
            icon="slider.horizontal.3"
            title="Edit Crew"
            note="Banner and joining"
            press={() => visit('settings', active.id)}
          />
        )}
      </View>
    </>
  );
}

export function Directory({ opponent }: { opponent?: Crew }) {
  const { data, act, open, selectCrew } = useGold();
  const { colors } = useTheme();
  const [term, query] = useState('');
  const [rows, setRows] = useState<Listing[]>([]);
  const [busy, setBusy] = useState('');
  const [pending, setPending] = useState(true);
  const [error, fail] = useState(false);
  const [more, setMore] = useState(false);
  const [retry, retryNow] = useState(0);
  const seq = useRef(0);
  const focused = useIsFocused();
  const links = useMedia(rows.map((r) => r.cover));
  const war = opponent?.id;
  const contest = useContest();
  const todayOpen = Date.now() < contest.closesAt;
  const [duration, setDuration] = useState(0);
  useEffect(() => {
    if (!todayOpen) setDuration(0);
  }, [todayOpen]);
  const available = war ? rows.filter((item) => !opponent?.wars.some((w) => !w.finished && w.other === item.id)) : rows;
  async function load(skip: number) {
    const turn = ++seq.current;
    fail(false);
    try {
      const items = await directory(term.trim(), skip, war);
      if (turn !== seq.current) return;
      setRows((prev) => (skip ? [...prev, ...items.filter((i) => !prev.some((r) => r.id === i.id))] : items));
      setMore(items.length === 24);
    } catch {
      if (turn === seq.current) fail(true);
    } finally {
      if (turn === seq.current) setPending(false);
    }
  }
  useEffect(() => {
    if (!focused) return;
    setPending(true);
    const timer = setTimeout(() => void load(0), term ? 200 : 0);
    return () => {
      clearTimeout(timer);
      seq.current++;
    };
  }, [focused, term, war, retry, data]);
  const choose = async (item: Listing) => {
    if (busy) return;
    Keyboard.dismiss();
    if (!war && item.joined) {
      selectCrew(item.id);
      showBoard();
      return;
    }
    if (!war && (!item.public || item.removed)) {
      open('join', item.id);
      return;
    }
    setBusy(item.id);
    if (
      await act(
        war ? 'duel' : 'join_public',
        war ? { crew: war, target: item.id, duration: duration === 0 ? 7 : 1 } : { crew: item.id },
      )
    ) {
      if (war) router.back();
      else showBoard();
    }
    setBusy('');
  };
  return (
    <>
      <Hero
        title={war ? 'Pick a rival' : 'Find a Crew'}
        note={war ? 'Pick the length and tap Challenge. Their host accepts in Wars.' : undefined}
      />
      {!!war && (
        <>
          {todayOpen ? (
            <View style={ui.row}>
              <Switcher values={['7 days', 'Today']} value={duration} choose={setDuration} />
            </View>
          ) : (
            <Text variant="button">7-day War · Starts tomorrow</Text>
          )}
          <Text variant="subhead" color="textMuted">
            {duration
              ? 'A sprint to 9 PM ET. Today’s points count.'
              : 'Lineups lock on acceptance. After 9 PM ET, play starts tomorrow.'}
          </Text>
        </>
      )}
      <View style={[ui.row, { backgroundColor: colors.fill, borderRadius: 18, paddingHorizontal: 16, gap: 10 }]}>
        <SymbolView name="magnifyingglass" tintColor={colors.textMuted} size={19} weight="semibold" />
        <Field
          style={[ui.grow, { fontFamily: fonts.label, paddingHorizontal: 0, paddingVertical: 12, minHeight: 50 }]}
          value={term}
          onChangeText={query}
          placeholder="Search Crews"
          clearButtonMode="while-editing"
          returnKeyType="search"
          maxLength={30}
        />
      </View>
      {!war && !term && <Shortcuts />}
      <View>
        <Text variant="title">{term.trim() ? 'Results' : war ? 'Available opponents' : 'All Crews'}</Text>
        {pending ? (
          <GhostRows label="Finding Crews" count={3} />
        ) : error ? (
          <Button title="Couldn’t load Crews. Try again" variant="quiet" onPress={() => retryNow((i) => i + 1)} />
        ) : (
          <>
            {available.map((item) => {
              const full = !war && !item.joined && item.players >= 24;
              const code = !war && !item.joined && (!item.public || item.removed);
              const action = war ? 'Challenge' : item.joined ? 'Open' : full ? 'Full' : code ? 'Code' : 'Join';
              return (
                <Press
                  key={item.id}
                  disabled={!!busy || full}
                  accessibilityLabel={action + ' ' + item.name}
                  style={[kit.listRow, { borderColor: colors.line }]}
                  onPress={() => void choose(item)}
                  onLongPress={() => reportCrew(item.id, item.name, () => retryNow((i) => i + 1))}
                  accessibilityHint="Hold to report"
                >
                  <View style={kit.thumbnail}>
                    <Artwork item={item} links={links} />
                  </View>
                  <View style={[ui.grow, { gap: 4 }]}>
                    <Text variant="button" numberOfLines={2}>
                      {item.name}
                    </Text>
                    <Text variant="caption" color="textMuted">
                      {item.public ? 'Public' : 'Private'} · {playerCount(item.players)}
                      {item.today ? ' · ' + item.today + ' played today' : ''}
                    </Text>
                  </View>
                  <View
                    style={[
                      kit.pill,
                      ui.row,
                      {
                        gap: 5,
                        paddingHorizontal: 12,
                        backgroundColor: full || code || (item.joined && !war) ? colors.fill : colors.accent,
                      },
                    ]}
                  >
                    {code && !full && <SymbolView name="lock.fill" size={12} tintColor={colors.text} />}
                    <Text
                      variant="caption"
                      style={{ fontFamily: fonts.strong }}
                      color={full || code || (item.joined && !war) ? 'text' : 'onAccent'}
                    >
                      {busy === item.id ? '…' : action}
                    </Text>
                  </View>
                </Press>
              );
            })}
            {!available.length && !more && (
              <Text color="textMuted" style={s.empty}>
                {term
                  ? 'No matches. Try a shorter name.'
                  : war
                    ? 'No new opponents right now. Your current matchups are in Wars.'
                    : 'No Crews yet. Yours could be the first.'}
              </Text>
            )}
            {more && <Button title="Show more" variant="quiet" onPress={() => load(rows.length)} />}
          </>
        )}
      </View>
    </>
  );
}

export function JoinCrew({ target }: { target?: string }) {
  const [code, setCode] = useState('');
  const { act } = useGold();
  const ok = code.length === 6 || code.length === 12;
  const join = async () => {
    if (ok && (await act('join', { text: code, crew: target || undefined }))) showBoard();
  };
  return (
    <>
      <Hero title="Join a Crew" note="Enter the six characters from your host. Joining is free." />
      <Field
        autoFocus
        placeholder="ABC123"
        value={code}
        onChangeText={(v) =>
          setCode(
            v
              .replace(/[^a-z0-9]/gi, '')
              .toUpperCase()
              .slice(0, 12),
          )
        }
        autoCapitalize="characters"
        accessibilityLabel="Invite code"
        style={{
          fontSize: code.length > 6 ? 22 : 32,
          letterSpacing: code.length > 6 ? 2 : 6,
          textAlign: 'center',
          lineHeight: 42,
        }}
        returnKeyType="join"
        onSubmitEditing={join}
      />
      <Button title="Join for free" disabled={!ok} onPress={join} />
      <Text variant="subhead" color="textMuted" style={{ textAlign: 'center' }}>
        Older 12-character invites still work.
      </Text>
      {!!target && <Button variant="quiet" title="Report this Crew" onPress={() => reportCrew(target, '', () => router.back())} />}
    </>
  );
}

export function EditCrew({ crew }: { crew?: Crew }) {
  const { act } = useGold();
  const { colors } = useTheme();
  const [name, setName] = useState(crew?.name ?? '');
  const [art, setArt] = useState(crew?.art ?? 'alpine');
  const [photo, setPhoto] = useState<Awaited<ReturnType<typeof chooseImage>>>();
  const [position, align] = useState(1);
  const [cover, setCover] = useState(crew?.cover ?? null);
  const [access, setAccess] = useState(crew?.public ?? false);
  const links = useMedia([cover]);
  const reduced = useReducedMotion();
  const agree = useAgree();
  const choose = async (camera: boolean) => {
    Keyboard.dismiss();
    if (!(await agree())) return;
    const img = await chooseImage(camera);
    if (img) {
      setPhoto(img);
      align(1);
      setCover(null);
    }
  };
  const save = async () => {
    Keyboard.dismiss();
    let id = cover;
    if (photo) {
      try {
        id = await uploadCover(await cropBanner(photo, position / 2));
      } catch {
        Alert.alert('Couldn’t upload the banner', 'Your changes are still here. Try again.');
        return;
      }
    }
    if (await act(crew ? 'customize' : 'create', { crew: crew?.id, text: name.trim(), art, cover: id, public: access })) {
      if (crew) router.back();
      else showBoard();
    }
  };
  return (
    <>
      {!crew && <Hero title="Create a Crew" note="You host. Everyone else plays for free." />}
      <View style={kit.banner}>
        <Animated.View
          style={StyleSheet.absoluteFill}
          key={photo?.uri ?? art}
          entering={reduced ? undefined : FadeIn.duration(180)}
        >
          <Artwork item={{ art, cover }} links={links} />
          {photo && (
            <Image
              source={photo.uri}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              contentPosition={{
                top: position === 0 ? '0%' : position === 1 ? '50%' : '100%',
                left: position === 0 ? '0%' : position === 1 ? '50%' : '100%',
              }}
            />
          )}
          <Shade />
        </Animated.View>
        <Text variant="heading" style={kit.white} adjustsFontSizeToFit numberOfLines={1}>
          {name.trim() || 'Your Crew'}
        </Text>
      </View>
      {photo && (
        <View style={ui.row}>
          <Switcher
            values={photo.width > photo.height * 2 ? ['Left', 'Center', 'Right'] : ['Top', 'Center', 'Bottom']}
            value={position}
            choose={align}
          />
        </View>
      )}
      {!crew && (
        <Field
          value={name}
          accessibilityLabel="Crew name"
          onChangeText={setName}
          maxLength={30}
          autoCapitalize="words"
          placeholder="Crew name"
          returnKeyType="done"
        />
      )}
      <View style={ui.compact}>
        <Text variant="button">Crew banner</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 3 }}>
          {[...Object.keys(illustrations), ...Object.keys(photographs)].map((k) => {
            const active = !photo && !cover && k === art;
            return (
              <Press
                key={k}
                accessibilityLabel={(illustrations[k as keyof typeof illustrations]?.[0] ?? k) + ' banner'}
                accessibilityState={{ selected: active }}
                onPress={() => {
                  setArt(k);
                  setPhoto(undefined);
                  setCover(null);
                }}
                style={[kit.thumbnail, { borderRadius: 15, width: 67, height: 62 }]}
              >
                <Artwork item={{ art: k, cover: null }} />
                {active && (
                  <View
                    style={[
                      StyleSheet.absoluteFill,
                      { borderRadius: 15, borderWidth: 3, borderColor: colors.accent, alignItems: 'flex-end', padding: 3 },
                    ]}
                  >
                    <SymbolView
                      name="checkmark.circle.fill"
                      size={17}
                      tintColor="#FFF9EE"
                      style={{ backgroundColor: '#1B1514', borderRadius: 10 }}
                    />
                  </View>
                )}
              </Press>
            );
          })}
        </ScrollView>
        <View style={ui.row}>
          {(['Photos', 'Camera'] as const).map((label, i) => (
            <Press
              key={label}
              style={[ui.grow, ui.row, kit.pill, { gap: 7, backgroundColor: colors.fill, minHeight: 44 }]}
              onPress={() => void choose(!!i)}
            >
              <SymbolView name={i ? 'camera' : 'photo'} tintColor={colors.text} size={18} />
              <Text variant="button" style={{ fontSize: 15 }}>
                {label}
              </Text>
            </Press>
          ))}
        </View>
      </View>
      <View style={ui.compact}>
        <Text variant="button">Who can join?</Text>
        <View style={ui.row}>
          {['Private', 'Public'].map((label, i) => {
            const active = access === !!i;
            return (
              <Press
                key={label}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                onPress={() => setAccess(!!i)}
                style={[
                  ui.row,
                  kit.pill,
                  ui.grow,
                  { gap: 7, minHeight: 48, backgroundColor: active ? colors.text : colors.fill },
                ]}
              >
                <SymbolView name={i ? 'globe' : 'lock.fill'} size={16} tintColor={active ? colors.bg : colors.text} />
                <Text variant="button" color={active ? 'bg' : 'text'}>
                  {label}
                </Text>
              </Press>
            );
          })}
        </View>
        <Text variant="subhead" color="textMuted">
          {access
            ? 'Anyone on RUSHES can join and see Crew entries.'
            : 'Only people with a code can join. Everyone still sees your Crew’s name and banner in the list.'}
        </Text>
      </View>
      <Button title={crew ? 'Save changes' : 'Create Crew'} disabled={name.trim().length < 2} onPress={save} />
    </>
  );
}

export function Members({ crew }: { crew: Crew }) {
  const { me } = useStore();
  const { act } = useGold();
  const { colors } = useTheme();
  const host = crew.host === me.id;
  const [copied, copy] = useState(false);
  const links = useMedia([crew.cover]);
  return (
    <>
      <View style={ui.row}>
        <View style={kit.thumbnail}>
          <Artwork item={crew} links={links} />
        </View>
        <View style={ui.grow}>
          <Text variant="heading">{crew.name}</Text>
          <Text color="textMuted" variant="subhead">
            {playerCount(crew.members.length)} · {crew.public ? 'Public' : 'Private'}
          </Text>
        </View>
      </View>
      {host && crew.code && (
        <>
          <View style={[ui.tile, ui.row, { backgroundColor: colors.fill }]}>
            <Press
              style={ui.grow}
              accessibilityLabel={'Copy invite code ' + crew.code}
              onPress={async () => {
                if (!crew.code) return;
                if (!Photos.copyCrewCode) {
                  await Share.share({ message: crew.code }).catch(() => {});
                  return;
                }
                try {
                  await Photos.copyCrewCode(crew.code);
                  copy(true);
                  setTimeout(() => copy(false), 1700);
                } catch {
                  Alert.alert('Couldn’t copy this code.');
                }
              }}
            >
              <Text variant="label" color="textMuted">
                {copied ? 'COPIED' : 'INVITE CODE'}
              </Text>
              <View style={ui.row}>
                <Text variant="heading" style={{ letterSpacing: 3 }}>
                  {crew.code}
                </Text>
                <SymbolView name={copied ? 'checkmark' : 'doc.on.doc'} tintColor={colors.textMuted} size={17} />
              </View>
            </Press>
            <Press
              accessibilityLabel="Share invite code"
              style={[ui.hit, { backgroundColor: colors.accent }]}
              onPress={() =>
                void Share.share({
                  message: 'Join ' + crew.name + ' on RUSHES! In Board → Crews → Join with a code, enter ' + crew.code + '.',
                }).catch(() => {})
              }
            >
              <SymbolView name="square.and.arrow.up" size={20} tintColor={colors.onAccent} weight="semibold" />
            </Press>
          </View>
          <Action
            icon="slider.horizontal.3"
            title="Edit Crew"
            note="Change your banner or who can join"
            press={() => visit('settings', crew.id)}
          />
        </>
      )}
      <View>
        {crew.members.map((p) => (
          <View key={p.id} style={[ui.row, { minHeight: 63 }]}>
            <Press
              style={[ui.row, ui.grow]}
              onPress={() =>
                p.id === me.id ? router.push('/profile') : router.push({ pathname: '/user/[id]', params: { id: p.id } })
              }
            >
              <Avatar user={p} size={44} />
              <View style={ui.grow}>
                <Name id={p.id}>{p.username}</Name>
              </View>
              <Text variant="subhead" color="textMuted">
                {p.id === crew.host ? 'Host' : 'Member'}
              </Text>
            </Press>
            {host && p.id !== me.id && (
              <Press
                style={ui.hit}
                accessibilityLabel={'Remove ' + p.username}
                onPress={() =>
                  confirm(
                    'Remove ' + p.username + '?',
                    'This also resets the invite code. They’ll need a new code to return.',
                    'Remove',
                    () => act('remove', { crew: crew.id, target: p.id }),
                  )
                }
              >
                <SymbolView name="ellipsis" size={19} tintColor={colors.text} />
              </Press>
            )}
          </View>
        ))}
      </View>
      {host && (
        <Button
          variant="grey"
          title="Change invite code"
          onPress={() =>
            confirm('Change the invite code?', 'Old invitations will stop working.', 'Change code', () =>
              act('rotate', { crew: crew.id }),
            )
          }
        />
      )}
      {!host && <Button variant="quiet" title="Report Crew" onPress={() => reportCrew(crew.id, crew.name)} />}
      <Button
        variant="quiet"
        title={host ? 'Close Crew' : 'Leave Crew'}
        onPress={() =>
          confirm(
            host ? 'Close this Crew?' : 'Leave ' + crew.name + '?',
            host ? 'Everyone will lose this Crew and its Fourth Shots.' : 'Your Crew photos will be removed.',
            host ? 'Close Crew' : 'Leave',
            async () => {
              if (await act(host ? 'close' : 'leave', { crew: crew.id })) showBoard();
            },
          )
        }
      />
    </>
  );
}
const s = StyleSheet.create({
  name: { fontFamily: fonts.title, fontSize: 18, lineHeight: 23 },
  note: { fontFamily: fonts.label, fontSize: 14 },
  empty: { paddingVertical: space.l },
});
