import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Avatar, Button, Press, Text } from '@/components/ui';
import { useGold, type Crew, type CrewArt } from '@/data/gold';
import { useStore } from '@/data/store';
import { fonts, motion, useTheme } from '@/theme';
import { Artwork, Shade, useMedia } from './CrewArt';
import { Action, Faces, Field, Hero, kit, Ranks, visit } from './CrewKit';
import { foil, ui } from './Shared';

type War = Crew['wars'][number];
function Side({
  item,
  links,
  points,
}: {
  item?: CrewArt & { name: string };
  links: Record<string, string>;
  points?: number | null;
}) {
  return (
    <View style={[kit.center, ui.grow, { gap: 10 }]}>
      <View style={[kit.center, s.crest, !item && s.empty]}>
        {item ? (
          <Artwork item={item} links={links} />
        ) : (
          <SymbolView name="questionmark" size={34} weight="bold" tintColor={foil.glint} />
        )}
      </View>
      <Text variant="button" numberOfLines={1} adjustsFontSizeToFit style={[kit.white, { fontSize: 16 }]}>
        {item?.name ?? 'Your rival'}
      </Text>
      <Text variant="displaySmall" numberOfLines={1} adjustsFontSizeToFit style={[kit.white, { fontSize: 29 }]}>
        {points == null ? '—' : points.toLocaleString()}
      </Text>
    </View>
  );
}
function Matchup({ crew, war, links }: { crew: Crew; war?: War; links: Record<string, string> }) {
  const { me } = useStore();
  const host = crew.host === me.id;
  const { act } = useGold();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const fill = useSharedValue(0);
  const a = war?.ours ?? Math.round(crew.members.reduce((sum, p) => sum + p.today, 0) / Math.max(1, crew.members.length));
  const b = war?.theirs ?? 0;
  const fraction = war?.accepted && a + b > 0 ? a / (a + b) : 0.5;
  useEffect(() => {
    fill.set(reduced ? fraction : withTiming(fraction, { duration: 560, easing: motion.ease }));
  }, [fill, fraction, reduced]);
  const progress = useAnimatedStyle(() => ({ width: (fill.get() * 100 + '%') as `${number}%` }));
  const args = { crew: crew.id, war: war?.id };
  const label = !war
    ? 'OPEN MATCH'
    : war.accepted
      ? war.finished
        ? 'FINAL'
        : war.duration === 7
          ? war.round === 0
            ? 'STARTS TOMORROW'
            : 'DAY ' + war.round + ' OF 7'
          : 'TODAY’S MATCH'
      : war.incoming
        ? 'CHALLENGE RECEIVED'
        : 'CHALLENGE SENT';
  return (
    <LinearGradient colors={['#3B2C25', '#231B17', '#191510']} style={[s.card, { gap: 17 }]}>
      <View style={[ui.row, kit.center, { gap: 7 }]}>
        <SymbolView name="flag.2.crossed.fill" size={16} tintColor={foil.mid} />
        <Text variant="label" style={{ color: foil.glint }}>
          {label}
        </Text>
      </View>
      <View style={[ui.row, { gap: 4 }]}>
        <Side item={crew} points={a} links={links} />
        <Text variant="displaySmall" style={{ color: colors.accent, fontSize: 23, transform: [{ rotate: '-8deg' }] }}>
          VS
        </Text>
        <Side item={war} points={war?.theirs} links={links} />
      </View>
      <View style={{ backgroundColor: '#FFF7EA44', height: 9, borderRadius: 8, overflow: 'hidden' }}>
        <Animated.View style={[progress, { height: 9, backgroundColor: colors.accent, borderRadius: 8 }]} />
      </View>
      <Text variant="subhead" style={[kit.white, s.center]}>
        {!war
          ? host
            ? 'Pick a Crew to go head to head.'
            : 'Your host can challenge another Crew.'
          : war.accepted
            ? war.finished
              ? a === b
                ? 'A tie.'
                : a > b
                  ? 'You won by ' + (a - b).toLocaleString() + ' points.'
                  : 'You lost by ' + (b - a).toLocaleString() + ' points.'
              : war.round === 0
                ? 'The lineups are locked in.'
                : a === b
                  ? 'You’re tied. Every shot counts.'
                  : 'You’re ' +
                    Math.abs(a - b).toLocaleString() +
                    ' ' +
                    (Math.abs(a - b) === 1 ? 'point' : 'points') +
                    (a > b ? ' ahead.' : ' behind.')
            : war.incoming
              ? war.name + ' wants to play ' + (war.duration === 7 ? 'for seven days.' : 'today.')
              : 'Waiting for ' + war.name + ' · ' + (war.duration === 7 ? '7 days' : 'Today')}
      </Text>
      {host && war && !war.accepted && (
        <View style={ui.row}>
          <Press
            style={[kit.pill, ui.grow, { backgroundColor: '#FFFFFF21', minHeight: 48 }]}
            onPress={() => void act('decline', args)}
          >
            <Text variant="button" style={kit.white}>
              {war.incoming ? 'Decline' : 'Cancel challenge'}
            </Text>
          </Press>
          {war.incoming && <Button title="Accept" style={ui.grow} onPress={() => act('accept', args)} />}
        </View>
      )}
    </LinearGradient>
  );
}
export function CrewWars({ crew }: { crew: Crew }) {
  const { me } = useStore();
  const { paid, open } = useGold();
  const links = useMedia([crew.cover, ...crew.wars.map((w) => w.cover)]);
  const current = crew.wars.filter((w) => !w.finished);
  const history = crew.wars.filter((w) => w.finished);
  const lineup = current.find((w) => w.accepted);
  const [showAll, toggle] = useState(false);
  return (
    <>
      <Hero title="Crew Wars" note="Highest average World score per player wins." />
      {current.length ? (
        (showAll ? current : current.slice(0, 1)).map((w) => <Matchup key={w.id} crew={crew} war={w} links={links} />)
      ) : (
        <Matchup crew={crew} links={links} />
      )}
      {current.length > 1 && (
        <Button
          variant="grey"
          title={showAll ? 'Show fewer' : 'Show ' + (current.length - 1) + ' more'}
          onPress={() => toggle(!showAll)}
        />
      )}
      {crew.host === me.id && (
        <Button
          title={current.length ? 'Challenge another Crew' : 'Challenge a Crew'}
          after={<SymbolView name="flag.2.crossed.fill" size={18} tintColor="#191411" />}
          onPress={() => (paid ? visit('opponent', crew.id) : open('create'))}
        />
      )}
      <Text variant="title">{lineup?.round === 0 ? 'Starting lineup' : 'Today’s lineup'}</Text>
      {lineup && (
        <Text variant="subhead" color="textMuted">
          Against {lineup.name} · Roster locked when the challenge was accepted.
        </Text>
      )}
      <Ranks crew={lineup ? { ...crew, members: crew.members.filter((p) => lineup.lineup.includes(p.id)) } : crew} />
      {!!history.length && (
        <>
          <Text variant="title">Recent results</Text>
          {history.map((w) => (
            <Matchup key={w.id} crew={crew} war={w} links={links} />
          ))}
        </>
      )}
    </>
  );
}

export function Trophy({ crew }: { crew: Crew }) {
  const { me } = useStore();
  const { act } = useGold();
  const [editing, edit] = useState(false);
  const [title, setTitle] = useState(crew.trophy);
  const top = Math.max(0, ...crew.members.map((p) => p.week));
  const holders = crew.members.filter((p) => p.week === top);
  const reduced = useReducedMotion();
  const scale = useSharedValue(reduced ? 1 : 0.65);
  useEffect(() => {
    if (!reduced) scale.set(withSpring(1, motion.object));
  }, [scale, reduced]);
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }, { rotate: 18 - scale.get() * 27 + 'deg' }] }));
  return (
    <>
      <LinearGradient
        colors={['#714B25', '#392817', '#211A14']}
        style={[s.card, { alignItems: 'center', gap: 16, paddingVertical: 28 }]}
      >
        <Text variant="label" style={{ color: foil.glint }}>
          THE TRAVELING TROPHY
        </Text>
        <Animated.View style={[s.coin, pop]}>
          <LinearGradient
            colors={[foil.edge, foil.glint, foil.mid, foil.edge, foil.glint]}
            start={{ x: 0, y: 1 }}
            end={{ x: 1, y: 0 }}
            style={[StyleSheet.absoluteFill, kit.center, { borderRadius: 70 }]}
          >
            <View style={[kit.center, { width: 114, height: 114, borderRadius: 58, borderWidth: 2, borderColor: '#FFF7D9B3' }]}>
              <SymbolView name="trophy.fill" size={64} tintColor="#714914" />
            </View>
          </LinearGradient>
        </Animated.View>
        <Text variant="heading" style={[s.center, { color: foil.glint, fontFamily: fonts.title }]}>
          {crew.trophy}
        </Text>
        {top > 0 ? (
          <View style={ui.row}>
            <Faces people={holders} />
            <Text variant="button" style={[kit.white, { flexShrink: 1 }]}>
              Held by {holders.map((p) => p.username).join(' & ')}
            </Text>
          </View>
        ) : (
          <Text variant="button" style={kit.white}>
            Up for grabs
          </Text>
        )}
        <Text variant="subhead" style={[s.center, kit.white]}>
          The highest seven-day score holds the cup.
        </Text>
      </LinearGradient>
      {me.id === crew.host &&
        (editing ? (
          <>
            <Field autoFocus value={title} onChangeText={setTitle} maxLength={26} placeholder="Trophy name" selectTextOnFocus />
            <View style={ui.row}>
              <Button
                style={ui.grow}
                title="Cancel"
                variant="grey"
                onPress={() => {
                  edit(false);
                  setTitle(crew.trophy);
                }}
              />
              <Button
                style={ui.grow}
                title="Save name"
                disabled={title.trim().length < 2}
                onPress={async () => {
                  if (await act('trophy', { crew: crew.id, text: title.trim() })) edit(false);
                }}
              />
            </View>
          </>
        ) : (
          <Action icon="pencil" title="Name your trophy" note="Make it yours, inside jokes welcome" press={() => edit(true)} />
        ))}
      <Text variant="title">Race for the cup</Text>
      <Ranks crew={crew} metric="week" />
      <Text variant="title">Past champions</Text>
      {!crew.pastCups?.length && (
        <Text color="textMuted">Sunday’s leaders earn a spot here after their first scored week.</Text>
      )}
      {crew.pastCups?.map((c) => {
        const player = crew.members.find((p) => p.id === c.uid);
        return player ? (
          <View key={c.day + c.uid} style={ui.row}>
            <Avatar user={player} />
            <View style={ui.grow}>
              <Text variant="button">{player.username}</Text>
              <Text color="textMuted" variant="caption">
                Week ending {c.day}
              </Text>
            </View>
            <Text variant="title">{c.score.toLocaleString()}</Text>
          </View>
        ) : null;
      })}
    </>
  );
}

/** Two names in full; a bigger tie is the first of them and how many more. */
const names = (people: { username: string }[]) =>
  people.length > 2 ? people[0].username + ' + ' + (people.length - 1) + ' more' : people.map((p) => p.username).join(' & ');
export function Awards({ crew }: { crew: Crew }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const best = Math.max(0, ...crew.members.map((p) => p.best));
  const shot = [...crew.photos].sort((a, b) => b.hearts - a.hearts)[0];
  const spotlight = shot?.hearts ? shot : undefined;
  const winners = crew.members.filter((p) => (spotlight ? p.id === spotlight.uid : p.best === best));
  const links = useMedia([crew.cover, spotlight?.id ?? null]);
  return (
    <>
      <Hero title="Crew Awards" note={crew.name + ' · Last seven days'} />
      <Pressable
        disabled={!spotlight}
        onPress={() => visit('photo', crew.id, spotlight?.id)}
        style={[kit.banner, { minHeight: 250, gap: 9 }]}
      >
        <Artwork item={crew} links={links} />
        {!!spotlight && !!links[spotlight.id] && (
          <Image source={links[spotlight.id]} cachePolicy="memory" style={StyleSheet.absoluteFill} />
        )}
        <Shade />
        <View style={[ui.row, { gap: 6 }]}>
          <SymbolView name="rosette" size={20} tintColor={foil.glint} />
          <Text variant="label" style={{ color: foil.glint }}>
            {spotlight ? 'CREW FAVORITE TODAY' : 'SHOT OF THE WEEK'}
          </Text>
        </View>
        <Text variant="heading" style={kit.white}>
          {spotlight ? crew.prompt : best ? best.toLocaleString() + ' points' : 'Who’s up first?'}
        </Text>
        {(!!spotlight || best > 0) && (
          <View style={ui.row}>
            <Faces people={winners} />
            <Text variant="button" style={[kit.white, { flexShrink: 1 }]}>
              {names(winners)}
              {spotlight ? ' · ' + spotlight.hearts + ' ♥' : ''}
            </Text>
          </View>
        )}
      </Pressable>
      <Text variant="title">This week’s winners</Text>
      {(
        [
          ['The Hot Hand', 'best', 'Best single shot', 'flame.fill'],
          ['Always There', 'days', 'Days played', 'bolt.fill'],
          ['The Heavyweight', 'week', 'Total points', 'trophy.fill'],
        ] as const
      ).map(([title, k, desc, icon], i) => {
        const n = Math.max(0, ...crew.members.map((p) => p[k]));
        const leaders = crew.members.filter((p) => p[k] === n);
        return (
          <Animated.View
            key={k}
            entering={reduced ? undefined : FadeInDown.delay(i * 55).duration(230)}
            style={[ui.row, { minHeight: 55 }]}
          >
            {n ? (
              <Avatar user={leaders[0]} size={47} />
            ) : (
              <View style={[ui.hit, { backgroundColor: colors.fill }]}>
                <SymbolView name={icon} size={22} tintColor={colors.bulb} />
              </View>
            )}
            <View style={[ui.grow, { gap: 4 }]}>
              <Text variant="button">{title}</Text>
              <Text variant="subhead" color="textMuted">
                {n
                  ? names(leaders) +
                    ' · ' +
                    n.toLocaleString() +
                    (k === 'days' ? (n === 1 ? ' day' : ' days') : ' pts')
                  : desc + ' · Open'}
              </Text>
            </View>
            <SymbolView name="medal.fill" size={23} tintColor={colors.bulb} />
          </Animated.View>
        );
      })}
    </>
  );
}
const s = StyleSheet.create({
  card: { padding: 21, borderRadius: 26, overflow: 'hidden' },
  center: { textAlign: 'center', fontFamily: fonts.label },
  crest: { width: 79, height: 79, borderRadius: 42, borderWidth: 2, borderColor: '#FFF0D787', overflow: 'hidden' },
  empty: { borderStyle: 'dashed', backgroundColor: '#FFFFFF10' },
  coin: {
    width: 130,
    height: 130,
    shadowColor: '#FFCB46',
    shadowOpacity: 0.35,
    shadowRadius: 19,
    shadowOffset: { width: 0, height: 3 },
  },
});
