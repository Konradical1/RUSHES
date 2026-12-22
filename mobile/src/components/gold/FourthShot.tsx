import { Four } from '@/components/gold/Four';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import { Alert, Keyboard, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeInRight, useReducedMotion } from 'react-native-reanimated';
import { Avatar, Button, Press, Text } from '@/components/ui';
import { useGold, type Crew } from '@/data/gold';
import { useStore } from '@/data/store';
import { prompts, shuffleIdeas } from '@/lib/fourthIdeas';
import { fonts, useTheme } from '@/theme';
import { pickPhoto, Shade, useMedia } from './CrewArt';
import { Action, confirm, Faces, Hero, kit, visit } from './CrewKit';
import { Switcher, ui } from './Shared';

const categories = Object.keys(prompts) as (keyof typeof prompts)[];
const newDeck = (key: keyof typeof prompts, last?: string) => ({
  cards: shuffleIdeas(prompts[key], last), at: 0,
});

function PromptCard({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={[s.prompt, { backgroundColor: colors.accent }]}>
      <View pointerEvents="none" style={s.four}><Four size={124} color="#FFFFFF30" /></View>
      {children}
    </View>
  );
}
export function Editor({ crew }: { crew: Crew }) {
  const [custom, mode] = useState(0);
  const [cat, category] = useState(0);
  const [decks, setDecks] = useState(() => categories.map(key => newDeck(key, crew.prompt ?? undefined)));
  const [posting, setPosting] = useState(false);
  const [own, write] = useState(crew.prompt ?? '');
  const { act } = useGold();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const label = categories[cat];
  const deck = decks[cat];
  const text = custom ? own.trim() : deck.cards[deck.at];
  const move = (step: -1 | 1) => {
    const next = deck.at + step;
    if (next < 0) return;
    // Retain the previous card at a reshuffle so Back always works.
    const cards = next < deck.cards.length ? deck.cards : [text, ...shuffleIdeas(prompts[label], text)];
    const at = next < deck.cards.length ? next : 1;
    setDecks(decks.map((old, i) => i === cat ? { cards, at } : old));
  };
  const send = async () => {
    if (posting) return;
    setPosting(true);
    if (await act('prompt', { crew: crew.id, text })) {
      router.replace({ pathname: '/crew', params: { view: 'fourth', id: crew.id } });
    } else setPosting(false);
  };
  return (
    <>
      <Hero title="Set the Fourth Shot" note={'Pick a challenge for ' + crew.name + '.'} />
      <View style={ui.row}>
        <Switcher values={['Get ideas', 'Write my own']} value={custom} choose={mode} />
      </View>
      {!custom && (
        <View style={s.chips}>
          {categories.map((title, n) => (
            <Press
              key={n}
              style={[kit.pill, { backgroundColor: n === cat ? colors.text : colors.fill, paddingHorizontal: 15 }]}
              accessibilityState={{ selected: n === cat }}
              onPress={() => category(n)}
            >
              <Text variant="subhead" color={cat === n ? 'bg' : 'text'} style={{ fontFamily: fonts.strong, fontSize: 14 }}>
                {title}
              </Text>
            </Press>
          ))}
        </View>
      )}
      <PromptCard>
        <Text variant="label" color="onAccent">
          {custom ? 'YOUR PROMPT' : label.toUpperCase()}
        </Text>
        {custom ? (
          <TextInput
            autoFocus
            multiline
            maxLength={100}
            value={own}
            onChangeText={write}
            placeholder="What should everyone capture?"
            placeholderTextColor="#2913088A"
            style={[s.big, kit.dark, { textAlignVertical: 'top' }]}
            selectionColor="#181310"
          />
        ) : (
          <Animated.View key={text} entering={reduced ? undefined : FadeInRight.duration(230)}>
            <Text style={[s.big, kit.dark]}>{text}</Text>
          </Animated.View>
        )}
        <View style={[ui.row, { justifyContent: 'space-between' }]}>
          {!custom && deck.at > 0 ? (
            <Press onPress={() => move(-1)} accessibilityLabel="Previous idea" style={[ui.row, { minHeight: 44, gap: 5 }]}>
              <SymbolView name="arrow.left" weight="bold" size={15} tintColor="#211810" />
              <Text variant="button" color="onAccent" style={{ fontSize: 14 }}>Back</Text>
            </Press>
          ) : (
            <Text variant="button" color="onAccent" style={{ fontSize: 14 }}>
              {custom ? own.length + ' / 100' : 'Crew only'}
            </Text>
          )}
          <Press
            style={[ui.row, kit.pill, { backgroundColor: '#FFF7E9', gap: 8, minHeight: 44 }]}
            onPress={() => (custom ? Keyboard.dismiss() : move(1))}
          >
            {!custom && <SymbolView name="shuffle" size={17} tintColor="#211810" weight="bold" />}
            <Text variant="button" color="onAccent" style={{ fontSize: 15 }}>
              {custom ? 'Done' : 'Next idea'}
            </Text>
          </Press>
        </View>
      </PromptCard>
      <Text variant="subhead" color="textMuted">
        Your Crew votes. The daily three stay the same.
      </Text>
      <Button
        title="Post to Crew"
        disabled={posting || text.length < 3}
        onPress={send}
        after={<SymbolView name="arrow.right" size={18} tintColor={colors.onAccent} />}
      />
    </>
  );
}

export function FourthShot({ crew }: { crew: Crew }) {
  const { me } = useStore();
  const { post, paid, open } = useGold();
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const links = useMedia(crew.photos.map((f) => f.id));
  const host = crew.host === me.id;
  const mine = crew.photos.find((p) => p.uid === me.id);
  const shoot = async (camera: boolean) => {
    const uri = await pickPhoto(camera);
    if (!uri) return;
    Alert.alert(
      mine ? 'Replace your Fourth Shot?' : 'Post to ' + crew.name + '?',
      'Only Crew members see your shot. It won’t change your World score.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: mine ? 'Replace' : 'Post',
          onPress: async () => {
            setBusy(true);
            await post(uri, { crew: crew.id });
            setBusy(false);
          },
        },
      ],
    );
  };
  return (
    <>
      <Press style={ui.row} onPress={() => visit('list', crew.id)}>
        <Faces people={crew.members} />
        <Text variant="button" style={ui.grow} numberOfLines={1}>
          {crew.name}
        </Text>
        <SymbolView name="chevron.down" size={14} tintColor={colors.textMuted} />
      </Press>
      <PromptCard>
        <Text variant="label" color="onAccent">
          FOURTH SHOT · TODAY
        </Text>
        <Text style={[s.big, kit.dark]}>
          {crew.prompt ?? (host ? 'What should everyone capture?' : 'Your host is picking today’s prompt.')}
        </Text>
        <View style={[ui.row, { justifyContent: 'space-between' }]}>
          <Text variant="subhead" color="onAccent">
            Until midnight ET
          </Text>
          <Text variant="button" color="onAccent">
            {crew.photos.length} of {crew.members.length} in
          </Text>
        </View>
      </PromptCard>
      {!!crew.prompt && (
        <>
          <View style={ui.row}>
            <Button
              title={busy ? 'Uploading…' : mine ? 'Retake' : 'Take your shot'}
              disabled={busy}
              style={ui.grow}
              onPress={() => shoot(true)}
              after={<SymbolView name="camera.fill" size={20} tintColor={colors.onAccent} />}
            />
            <Press
              accessibilityLabel="Choose from Photos"
              disabled={busy}
              style={[ui.hit, { backgroundColor: colors.fill, width: 56, height: 56 }]}
              onPress={() => void shoot(false)}
            >
              <SymbolView name="photo" tintColor={colors.text} size={22} />
            </Press>
          </View>
          <Text variant="subhead" color="textMuted" style={{ textAlign: 'center' }}>
            Only your Crew sees this. No World points.
          </Text>
          <View style={ui.row}>
            <Text variant="title" style={ui.grow}>
              The entries
            </Text>
            <Text variant="caption" color="textMuted">
              Members only
            </Text>
          </View>
          <View style={s.chips}>
            {crew.photos.map((f) => (
              <Press
                key={f.id}
                style={[s.photo, { backgroundColor: colors.fill }]}
                onPress={() => visit('photo', crew.id, f.id)}
              >
                <Image source={links[f.id]} style={StyleSheet.absoluteFill} cachePolicy="memory" />
                <Shade />
                <Text variant="caption" style={[kit.white, { fontFamily: fonts.strong }]} numberOfLines={1}>
                  {f.uid === me.id ? 'You' : crew.members.find((m) => m.id === f.uid)?.username}
                </Text>
                <View style={[ui.row, { gap: 4 }]}>
                  <SymbolView name={f.liked ? 'heart.fill' : 'heart'} size={13} tintColor={f.liked ? colors.accent : '#FFF'} />
                  <Text variant="caption" style={kit.white}>
                    {f.hearts}
                  </Text>
                </View>
              </Press>
            ))}
            {!crew.photos.length && (
              <Press style={[s.first, ui.row, { backgroundColor: colors.fill }]} onPress={() => void shoot(false)}>
                <SymbolView name="photo.badge.plus" size={25} tintColor={colors.textMuted} />
                <Text variant="subhead" color="textMuted">
                  Be the first to post a shot.
                </Text>
              </Press>
            )}
          </View>
        </>
      )}
      {host && !crew.photos.length && (
        <Action
          icon="wand.and.stars"
          title={crew.prompt ? 'Change the prompt' : 'Set the Fourth Shot'}
          note="Write one or shuffle ideas"
          press={() => visit('editor', crew.id)}
        />
      )}
      {!host && (
        <Action
          icon="plus"
          title="Host your own Crew"
          note="Choose the Fourth Shot"
          locked={!paid}
          press={() => open('create')}
        />
      )}
    </>
  );
}
export function CrewPhoto({ crew, id }: { crew: Crew; id: string }) {
  const { me } = useStore();
  const { act } = useGold();
  const { colors } = useTheme();
  const links = useMedia([id]);
  const item = crew.photos.find((p) => p.id === id);
  if (!item) return <Text>This entry is no longer available.</Text>;
  const member = crew.members.find((p) => p.id === item.uid);
  return (
    <>
      <Text variant="heading">{crew.prompt}</Text>
      <Image
        source={links[id]}
        cachePolicy="memory"
        contentFit="contain"
        style={{ width: '100%', aspectRatio: 0.85, borderRadius: 24, backgroundColor: colors.fill }}
      />
      <View style={ui.row}>
        {member && <Avatar user={member} />}
        <Text variant="button" style={ui.grow}>
          {member?.username}
        </Text>
        <Press
          disabled={me.id === item.uid}
          style={[ui.row, kit.pill, { backgroundColor: colors.fill, minHeight: 46 }]}
          accessibilityLabel={item.liked ? 'Remove heart' : 'Give heart'}
          onPress={() => void act('heart', { file: id })}
        >
          <SymbolView name={item.liked ? 'heart.fill' : 'heart'} size={22} tintColor={colors.accentText} />
          <Text variant="button">{item.hearts}</Text>
        </Press>
      </View>
      {(me.id === item.uid || me.id === crew.host) && (
        <Button
          variant="quiet"
          title="Remove photo"
          onPress={() =>
            confirm('Remove photo?', 'This removes it for everyone in the Crew.', 'Remove', async () => {
              if (await act('remove_photo', { file: id })) router.back();
            })
          }
        />
      )}
    </>
  );
}
const s = StyleSheet.create({
  prompt: { borderRadius: 26, padding: 20, overflow: 'hidden', gap: 18 },
  big: { fontFamily: fonts.display, fontSize: 32, lineHeight: 37, letterSpacing: -1, minHeight: 131 },
  four: { position: 'absolute', right: 8, top: 0, bottom: 0, justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  photo: {
    width: '31.6%',
    aspectRatio: 0.78,
    borderRadius: 17,
    overflow: 'hidden',
    padding: 10,
    justifyContent: 'flex-end',
    gap: 4,
  },
  first: { width: '100%', minHeight: 68, borderRadius: 18, paddingHorizontal: 18 },
});
