import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useRef, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
// Not the react-native-screens one used elsewhere: inside a Modal it reports no insets.
import { SafeAreaView } from 'react-native-safe-area-context';

import { GlassButton } from '@/components/Glass';
import { ReelVideo, useFirstFrame } from '@/components/ReelVideo';
import { Text } from '@/components/ui';
import type { Clip } from '@/data/types';
import { FIXED_MAX_SCALE, OnVideo, radius, space, videoChrome } from '@/theme';

const TILE_W = 48;
const TILE_H = 64;

const describe = (clip: Clip) =>
  `${clip.kind === 'video' ? 'Clip' : 'Photo'} from ${new Date(clip.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;

type ClipStripProps = { clips: Clip[]; emptyText: string; onOpen: (clip: Clip) => void };

/** Today's clips, newest last, with a count above. Scrolls to the newest when one is added. */
export function ClipStrip({ clips, emptyText, onOpen }: ClipStripProps) {
  const scroll = useRef<ScrollViewInstance>(null);
  const reduceMotion = useReducedMotion();

  return (
    <View style={s.strip}>
      <Text variant="caption" color={clips.length ? 'text' : 'textMuted'} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.count}>
        {clips.length ? `${clips.length} ${clips.length === 1 ? 'clip' : 'clips'} so far` : emptyText}
      </Text>
      {clips.length > 0 && (
        <ScrollView
          ref={scroll}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.row}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: !reduceMotion })}
        >
          {clips.map((clip) => (
            <Tile key={clip.id} clip={clip} onPress={() => onOpen(clip)} />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function Tile({ clip, onPress }: { clip: Clip; onPress: () => void }) {
  const thumb = useFirstFrame(clip.kind === 'video' ? clip.uri : null);
  const [imageFailed, setFailed] = useState(false);
  const failed = imageFailed || thumb === null;
  const source = clip.kind === 'video' ? thumb : clip.uri;

  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={describe(clip)} accessibilityHint="Opens it full screen" style={s.tile}>
      {failed ? (
        <SymbolView name="exclamationmark.triangle" size={16} tintColor={videoChrome.textMuted} />
      ) : (
        source && <Image source={source} contentFit="cover" style={StyleSheet.absoluteFill} onError={() => setFailed(true)} />
      )}
      {clip.kind === 'video' && (
        <View style={s.badge}>
          <SymbolView name="play.fill" size={9} tintColor={videoChrome.text} />
        </View>
      )}
    </Pressable>
  );
}

/** Full-screen look at one clip, with Done and Delete (confirmed by a system alert). Mount it only while open. */
export function ClipPreview({ clip, onClose, onDelete }: { clip: Clip; onClose: () => void; onDelete: () => void }) {
  const [failed, setFailed] = useState(false);

  const confirmDelete = () =>
    Alert.alert('Delete this clip?', "It won't be in tonight's reel.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: onDelete },
    ]);

  return (
    <Modal visible animationType="fade" presentationStyle="fullScreen" supportedOrientations={['portrait']} onRequestClose={onClose}>
      <OnVideo>
        <View style={s.preview}>
          {clip.kind === 'video' ? (
            <ReelVideo source={clip.uri} active fill muted={false} posterColor={videoChrome.bg} accessibilityLabel={describe(clip)} />
          ) : failed ? (
            <View style={[StyleSheet.absoluteFill, s.center]}>
              <Text variant="subhead" color="textMuted">This clip didn't load.</Text>
            </View>
          ) : (
            <Image
              source={clip.uri}
              contentFit="contain"
              style={StyleSheet.absoluteFill}
              onError={() => setFailed(true)}
              accessible
              accessibilityLabel={describe(clip)}
            />
          )}
          <SafeAreaView edges={['top', 'bottom']} style={s.previewChrome}>
            <View style={s.previewTop}>
              <GlassButton label="Done" title="Done" onPress={onClose} />
            </View>
            <GlassButton label="Delete" title="Delete" icon="trash" iconColor={videoChrome.red} onPress={confirmDelete} />
          </SafeAreaView>
        </View>
      </OnVideo>
    </Modal>
  );
}

const s = StyleSheet.create({
  strip: { gap: space.s },
  count: { paddingHorizontal: space.side, fontWeight: '600' },
  row: { gap: space.s, paddingHorizontal: space.side, minHeight: TILE_H },
  tile: {
    width: TILE_W, height: TILE_H, borderRadius: radius.card, overflow: 'hidden', backgroundColor: videoChrome.surface,
    borderWidth: StyleSheet.hairlineWidth, borderColor: videoChrome.line, alignItems: 'center', justifyContent: 'center',
  },
  badge: {
    position: 'absolute', left: space.xs, bottom: space.xs, width: 18, height: 18, borderRadius: 9,
    backgroundColor: videoChrome.bg, alignItems: 'center', justifyContent: 'center',
  },
  preview: { flex: 1, backgroundColor: videoChrome.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  previewChrome: { flex: 1, justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space.side, paddingBottom: space.l },
  previewTop: { alignSelf: 'stretch', alignItems: 'flex-end', paddingTop: space.s },
});
