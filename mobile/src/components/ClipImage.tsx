import { Image, type ImageContentFit, type ImageStyle } from 'expo-image';
import type { StyleProp } from 'react-native';

import { useFirstFrame } from '@/components/ReelVideo';
import type { RollItem } from '@/data/types';

/** A photo or video from the roll as a still: the photo, or the video's first frame (nothing while it is read). */
export function ClipImage({ item, style, contentFit = 'cover' }: { item: RollItem; style?: StyleProp<ImageStyle>; contentFit?: ImageContentFit }) {
  const video = item.kind === 'video';
  const frame = useFirstFrame(video ? item.uri : null);
  return <Image source={video ? (frame ?? null) : item.uri} style={style} contentFit={contentFit} />;
}
