import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Photos from '../../modules/photos';
import { EditCrew, JoinCrew } from '@/components/gold/CrewSetup';
import { Duel, Ratings, Ticket, Week } from '@/components/gold/Highlights';
import { Action, Hero } from '@/components/gold/CrewKit';
import { GoldCard } from '@/components/gold/Card';
import { Offer } from '@/components/gold/Offer';
import { Mark, Name, Switcher, ui } from '@/components/gold/Shared';
import { GhostRows } from '@/components/Ghost';
import { Avatar, Button, Press, Text } from '@/components/ui';
import { useContest, type Slot } from '@/data/contest';
import { useGold } from '@/data/gold';
import { manage } from '@/lib/purchases';
import { useStore } from '@/data/store';
import { aimAt } from '@/components/home/still';
import { radius, space, statusBar, useTheme } from '@/theme';

const titles = {
  gold: 'RUSHES Gold',
  create: 'Create a Crew',
  join: 'Join a Crew',
  stats: 'Advanced stats',
  verdict: 'People’s Verdict',
  rivals: 'Rivals',
  identity: 'Gold Identity',
  ticket: 'Golden Ticket',
  challenge: 'Send a Challenge',
  motion: 'Motion Shot',
  offer: 'RUSHES Gold',
};
type Page = keyof typeof titles;
const periods = ['today', 'week', 'month'] as const;
export default function Gold() {
  const params = useLocalSearchParams<{ view: string; target: string }>();
  const start = Object.hasOwn(titles, params.view ?? '') ? (params.view as Page) : 'gold';
  const [page, go] = useState<Page>(start);
  const [target, choose] = useState(params.target ?? '');
  const [icon, setIcon] = useState('Original');
  useEffect(() => {
    if (page === 'identity')
      void Photos.currentIcon?.()
        .then((v) => setIcon(v || 'Original'))
        .catch(() => {});
  }, [page]);
  const [slot, setSlot] = useState(0);
  const [period, setPeriod] = useState(1);
  const { data, enabled, paid, act, reload, loading, failed } = useGold();
  const { me, friends } = useStore();
  const { colors } = useTheme();
  const safe = useSafeAreaInsets();
  const contest = useContest();
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const gated =
    !paid && page !== 'join' && !(page === 'motion' && data.freeMotion) && !(page === 'rivals' && data.challenges.length > 0);
  const showOffer = page === 'offer' || gated;
  if (!enabled)
    return (
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <Button title="Back to RUSHES" onPress={close} />
      </View>
    );
  if (showOffer && !loading)
    return (
      <>
        <Stack.Screen options={statusBar('light')} />
        <Offer
          intent={page}
          close={close}
          done={() => {
            if (page === 'offer') go('gold');
          }}
        />
      </>
    );
  const pick = async () => {
    const isTicket = page === 'ticket';
    if (await act(isTicket ? 'ticket' : 'challenge', { target, slot })) {
      Alert.alert(
        isTicket ? 'Gold unlocked for your friend' : 'Challenge sent',
        isTicket ? 'They have seven days of Gold.' : 'You can see both scores in Rivals.',
      );
      go(isTicket ? 'gold' : 'rivals');
    }
  };
  const confirmGift = () =>
    Alert.alert(
      'Give ' + friends.find((p) => p.id === target)?.username + ' Gold?',
      'This uses your Golden Ticket for this month. Their seven days start now.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Give Gold', onPress: () => void pick() },
      ],
    );
  const player = data.self;
  const metric = periods[period];
  const rival =
    data.rivals.find((p) => p.id === target) ??
    [...data.rivals].sort(
      (a, b) => Math.abs(a[metric] - (player?.[metric] ?? 0)) - Math.abs(b[metric] - (player?.[metric] ?? 0)),
    )[0];
  const verdict = data.reports.find((r) => r.slot === slot);
  const photo = contest.mine[slot]?.uri;
  return (
    <View style={{ flex: 1, paddingTop: safe.top, backgroundColor: colors.bg }}>
      <Stack.Screen options={statusBar('auto')} />
      <View style={[ui.row, s.header]}>
        <Press
          style={[ui.hit, { backgroundColor: colors.fill }]}
          accessibilityLabel="Back"
          onPress={() =>
            page === 'verdict'
              ? go('stats')
              : page === 'challenge' && start !== 'challenge'
                ? go('rivals')
                : page === start || page === 'gold'
                  ? close()
                  : go('gold')
          }
        >
          <SymbolView
            name={page === start || page === 'gold' ? 'xmark' : 'chevron.left'}
            size={18}
            weight="semibold"
            tintColor={colors.text}
          />
        </Press>
        <Text variant="title" adjustsFontSizeToFit numberOfLines={1}>
          {page === 'create' || page === 'join' ? 'Crews' : titles[page]}
        </Text>
        <View style={ui.hit}>
          <Mark size={24} />
        </View>
      </View>
      <ScrollView
        key={page}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: space.side, paddingBottom: safe.bottom + space.xl, gap: space.l }}
      >
        {failed && <Button title="Couldn’t refresh. Try again" variant="grey" onPress={reload} />}
        {loading ? (
          <GhostRows label="Checking Gold" />
        ) : page === 'create' ? (
          <EditCrew />
        ) : page === 'join' ? (
          <JoinCrew target={start === 'join' ? target : undefined} />
        ) : page === 'gold' ? (
          <>
            <GoldCard />
            <Text variant="label" color="bulb">
              {!data.until || Date.parse(data.until) < Date.now()
                ? 'GOLD ACTIVE'
                : (data.plan?.renews && data.plan.until === data.until ? 'RENEWS ' : 'GOLD THROUGH ') + new Date(data.until).toLocaleDateString()}
            </Text>
            <View>
              <Action
                icon="person.2"
                title="Start a Crew"
                note="Your board and a private Fourth Shot"
                press={() => go('create')}
              />
              <Action icon="infinity" title="Motion Shots" note="Loop or Boomerang" press={() => go('motion')} />
              <Action
                icon="chart.bar.fill"
                title="Advanced stats"
                note="Judge Report and People’s Verdict"
                press={() => go('stats')}
              />
              <Action
                icon="flag.checkered"
                title="Rivals"
                note="Compare scores and challenge a friend"
                press={() => go('rivals')}
              />
              <Action
                icon="person.crop.circle"
                title="Gold identity"
                note="Name, badge and app icon"
                press={() => go('identity')}
              />
              <Action
                icon="ticket"
                title="Golden Ticket"
                note={data.ticket ? 'Give a friend seven days of Gold' : 'Next ticket available next month'}
                press={() => {
                  choose('');
                  go('ticket');
                }}
              />
              <Action
                icon="eye.slash"
                title="Incognito"
                note="Hide your name and avatar on the World board"
                press={() => void act('incognito', { on: !data.incognito })}
                trailing={
                  <Switch
                    value={data.incognito}
                    onValueChange={(on) => void act('incognito', { on })}
                    trackColor={{ true: colors.accent }}
                  />
                }
              />
            </View>
            {!!data.plan && <Button title="Manage subscription" variant="quiet" onPress={() => manage(me.id)} />}
          </>
        ) : page === 'identity' ? (
          <>
            <GoldCard />
            <Action
              icon="crown"
              title="Gold name and badge"
              press={() => void act('badge', { on: !data.badge })}
              trailing={
                <Switch
                  value={data.badge}
                  onValueChange={(on) => void act('badge', { on })}
                  trackColor={{ true: colors.accent }}
                />
              }
            />
            <Text variant="title">App icon</Text>
            <View style={ui.row}>
              {[
                ['Original', require('../../assets/images/icon.png')],
                ['Gold', require('../../assets/gold/Gold.appiconset/icon.png')],
                ['Midnight', require('../../assets/gold/Midnight.appiconset/icon.png')],
                ['Sunset', require('../../assets/gold/Sunset.appiconset/icon.png')],
              ].map(([label, image]) => (
                <Press
                  key={label}
                  style={[ui.grow, { gap: space.s, alignItems: 'center' }]}
                  onPress={async () => {
                    if (!Photos.changeIcon) return Alert.alert('Available on iPhone');
                    try {
                      await Photos.changeIcon(label === 'Original' ? null : label);
                      setIcon(label);
                    } catch {
                      Alert.alert('Couldn’t change your icon. Please try again.');
                    }
                  }}
                >
                  <Image
                    source={image}
                    style={{
                      width: '100%',
                      aspectRatio: 1,
                      borderRadius: 16,
                      borderWidth: icon === label ? 3 : 1,
                      borderColor: icon === label ? colors.accent : colors.line,
                    }}
                  />
                  <Text variant="caption" numberOfLines={1} adjustsFontSizeToFit>
                    {label}
                  </Text>
                </Press>
              ))}
            </View>
            <Button
              variant="grey"
              title="Change profile picture"
              onPress={() => router.dismissTo({ pathname: '/profile', params: { editPicture: String(Date.now()) } })}
            />
          </>
        ) : page === 'motion' ? (
          <>
            <Text variant="heading">Pick a shot to film.</Text>
            <Text color="textMuted">
              Hold the shutter for a clip, then choose Loop or Boomerang. The judge and voters see one still. Friends can
              watch three silent seconds after voting.
            </Text>
            {!paid && (
              <Text variant="button" color="bulb">
                One free Motion Shot this week
              </Text>
            )}
            <View>
              {contest.words.map((word, i) => (
                <Action
                  key={i}
                  icon="video"
                  title={word}
                  note={contest.mine[i] ? 'A swap resets votes' : 'Film this shot'}
                  press={() => {
                    if (!contest.open || contest.loading || contest.failed || contest.mine[i]?.swapsLeft === 0)
                      return Alert.alert('This shot isn’t open for an entry right now.');
                    aimAt(i as Slot, true);
                    router.dismissTo('/camera');
                  }}
                />
              ))}
            </View>
          </>
        ) : page === 'verdict' ? (
          <>
            <Hero
              title={contest.words[slot]}
              note={verdict?.count ? verdict.count + ' ratings · ' + verdict.average + ' average' : 'No ratings yet'}
            />
            {!!photo && <Image source={photo} style={{ width: '100%', aspectRatio: 1.34, borderRadius: 24 }} />}
            <Ratings slot={slot} />
          </>
        ) : page === 'stats' ? (
          <>
            <Hero title="Your week" note="World points from the last seven days" />
            <Week />
            <View style={s.metrics}>
              {[
                ['7 days', player?.week],
                ['30 days', player?.month],
                ['Best this week', player?.best],
              ].map(([k, n]) => (
                <View key={k} style={ui.grow}>
                  <Text variant="heading" adjustsFontSizeToFit numberOfLines={1}>
                    {n?.toLocaleString() ?? '—'}
                  </Text>
                  <Text variant="caption" color="textMuted">
                    {k}
                  </Text>
                </View>
              ))}
            </View>
            <Text variant="heading">Judge Report</Text>
            {!contest.mine.some((e) => e?.parts) && (
              <Text color="textMuted">Enter a photo today to see how the judge scored it.</Text>
            )}
            {contest.mine.map(
              (e, i) =>
                e?.parts && (
                  <View key={i} style={[ui.tile, { backgroundColor: colors.fill }]}>
                    <View style={ui.row}>
                      {e.uri && <Image source={e.uri} style={s.thumb} />}
                      <View style={ui.grow}>
                        <Text variant="button">{contest.words[i]}</Text>
                        <Text variant="caption" color="textMuted">
                          {e.line ?? 'Scored'}
                        </Text>
                      </View>
                      <Text variant="title">{e.ai}/400</Text>
                    </View>
                    {Object.entries(e.parts).map(([part, num]) => (
                      <View key={part} style={ui.row}>
                        <Text variant="caption" style={{ width: 70, textTransform: 'capitalize' }}>
                          {part}
                        </Text>
                        <View style={[s.meter, { backgroundColor: colors.line }]}>
                          <View style={{ height: 6, width: `${num * 10}%`, backgroundColor: colors.accent }} />
                        </View>
                        <Text variant="caption">{num}/10</Text>
                      </View>
                    ))}
                  </View>
                ),
            )}
            <Text variant="heading">People’s Verdict</Text>
            <View>
              {contest.words.map((word, i) => {
                const report = data.reports.find((r) => r.slot === i);
                return (
                  <Action
                    key={i}
                    icon="star.fill"
                    title={word}
                    note={report?.count ? report.average + ' / 5 · ' + report.count + ' votes' : 'No votes yet'}
                    press={() => {
                      setSlot(i);
                      go('verdict');
                    }}
                  />
                );
              })}
            </View>
          </>
        ) : page === 'rivals' ? (
          <>
            {paid && (
              <>
                <View style={ui.row}>
                  <Switcher values={['Today', '7 days', '30 days']} value={period} choose={setPeriod} />
                </View>
                {player && <Duel self={player} rival={rival} metric={metric} />}
                {rival && (
                  <Button
                    title={'Challenge ' + rival.username}
                    onPress={() => {
                      choose(rival.id);
                      go('challenge');
                    }}
                  />
                )}
                {!!rival && <Text variant="title">My rivals</Text>}
                {!!rival &&
                  [...(player ? [player] : []), ...data.rivals]
                    .sort((a, b) => b[metric] - a[metric])
                    .map((p, i) => (
                      <Press
                        key={p.id}
                        style={[ui.row, { minHeight: 50 }]}
                        onPress={() => {
                          if (p.id !== me.id) choose(p.id);
                          else go('stats');
                        }}
                      >
                        <Text variant="label" color="textMuted">
                          {i + 1}
                        </Text>
                        <Avatar user={p} />
                        <View style={ui.grow}>
                          <Name id={p.id}>{p.id === me.id ? 'You' : p.username}</Name>
                        </View>
                        <Text variant="title" color={p.id === rival?.id ? 'accentText' : 'text'}>
                          {p[metric].toLocaleString()}
                        </Text>
                      </Press>
                    ))}
              </>
            )}
            {paid && !rival && <Button title="Find a friend" onPress={() => router.dismissTo('/friends')} />}
            {!!data.challenges.length && <Text variant="title">Today’s challenges</Text>}
            {data.challenges.map((c) => (
              <View key={c.sender + c.target} style={[ui.tile, { backgroundColor: colors.fill }]}>
                <Text variant="button">
                  {contest.words[c.slot]} · {c.sender === me.id ? 'Sent' : 'Received'}
                </Text>
                <Text>
                  You {c.mine ?? '—'} / {c.username} {c.theirs ?? '—'}
                </Text>
              </View>
            ))}
            {!paid && <Button title="Unlock Rivals" variant="grey" onPress={() => go('offer')} />}
          </>
        ) : (
          <>
            <Text variant="heading">{page === 'ticket' ? 'Seven days on you.' : 'One prompt. Two friends.'}</Text>
            <Text color="textMuted">
              {page === 'ticket'
                ? 'One Golden Ticket a month. Gold starts for your friend when you send it.'
                : 'The higher score on this shot wins today. No extra entry needed.'}
            </Text>
            {page === 'ticket' && (
              <>
                <Ticket />
                {!!friends.length && <Text variant="title">Pick a friend</Text>}
              </>
            )}
            {page === 'challenge' && (
              <View>
                {contest.words.map((word, i) => (
                  <Press
                    key={i}
                    onPress={() => setSlot(i)}
                    style={[
                      ui.row,
                      {
                        padding: 14,
                        marginVertical: 3,
                        backgroundColor: slot === i ? colors.text : colors.fill,
                        borderRadius: 16,
                      },
                    ]}
                  >
                    <Text variant="label" color={slot === i ? 'bg' : 'textMuted'}>
                      {i + 1}
                    </Text>
                    <Text variant="button" style={ui.grow} color={slot === i ? 'bg' : 'text'}>
                      {word}
                    </Text>
                    {slot === i && <SymbolView name="checkmark.circle.fill" tintColor={colors.accent} size={22} />}
                  </Press>
                ))}
              </View>
            )}
            {!friends.length && <Button title="Find a friend" variant="grey" onPress={() => router.dismissTo('/friends')} />}
            {friends.map((p) => (
              <Press key={p.id} style={ui.row} onPress={() => choose(p.id)}>
                <Avatar user={p} />
                <Text style={ui.grow}>{p.username}</Text>
                <SymbolView
                  name={target === p.id ? 'checkmark.circle.fill' : 'circle'}
                  tintColor={target === p.id ? colors.accentText : colors.textMuted}
                  size={22}
                />
              </Press>
            ))}
            {!!friends.length && (
              <Button
                disabled={!target || (page === 'ticket' && !data.ticket)}
                title={page === 'ticket' ? (data.ticket ? 'Send Golden Ticket' : 'Ticket used this month') : 'Send challenge'}
                onPress={page === 'ticket' ? confirmGift : pick}
              />
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}
const s = StyleSheet.create({
  header: { paddingHorizontal: space.side, paddingVertical: space.s, justifyContent: 'space-between' },
  metrics: { flexDirection: 'row', gap: space.m },
  thumb: { width: 54, height: 64, borderRadius: radius.tile },
  meter: { height: 6, flex: 1, borderRadius: radius.pill, overflow: 'hidden' },
});
