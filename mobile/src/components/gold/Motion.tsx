import { SymbolView } from 'expo-symbols';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { Press, Text } from '@/components/ui';
import { reportPhoto } from '@/components/home/moderation';
import { mediaLinks, useGold } from '@/data/gold';
import { radius, space, videoChrome } from '@/theme';
import { ui } from './Shared';

export function Loop({ uri, stop }: { uri: string; stop?: () => void }) {
  const player = useVideoPlayer(uri, p => { p.muted = true; p.loop = true; p.play(); });
  return <View style={StyleSheet.absoluteFill}>
    <VideoView style={StyleSheet.absoluteFill} player={player} nativeControls={false} contentFit="contain" allowsVideoFrameAnalysis={false} />
    {stop && <Press onPress={stop} accessibilityLabel="Stop preview" style={s.stop}>
      <SymbolView name="pause.fill" size={18} tintColor={videoChrome.text} />
    </Press>}
  </View>;
}

// The signed link is checked again on the server. Never pass it to a voting card.
export function MotionReveal({ entry, close }: { entry: string; close?: () => void }) {
  const { data } = useGold();
  const reduce = useReducedMotion();
  const [url, setUrl] = useState('');
  const allowed = data.motions.includes(entry);
  useEffect(() => {
    if (!allowed || (reduce && !close)) return;
    let alive = true;
    void mediaLinks([entry]).then(links=>{if(alive)setUrl(links[entry] ?? '');}).catch(()=>{});
    return ()=>{alive=false;};
  },[entry,allowed,reduce]);
  if (!url || !allowed) return null;
  return <View style={[StyleSheet.absoluteFill,close && s.reveal]} pointerEvents={close ? 'auto':'none'}>
    <Loop uri={url} />
    {close && <Press onPress={() => reportPhoto(entry, undefined, close)} accessibilityLabel="Report this clip" style={[s.stop, { bottom: undefined, top: space.l }]}><SymbolView name="ellipsis" size={18} tintColor={videoChrome.text} /></Press>}
    {close && <Press onPress={close} style={[ui.row,s.next]}><Text variant="button" style={{color:videoChrome.text}}>Motion Shot  ·  Next</Text><SymbolView name="arrow.right" tintColor={videoChrome.text} size={18}/></Press>}
  </View>;
}
const s=StyleSheet.create({
  stop:{position:'absolute',left:space.l,bottom:space.l,width:44,height:44,borderRadius:22,backgroundColor:'#14110FBF',alignItems:'center',justifyContent:'center'},
  reveal:{backgroundColor:videoChrome.bg,borderRadius:radius.card,overflow:'hidden'},
  next:{position:'absolute',bottom:space.l,right:space.l,padding:space.l,backgroundColor:'#14110FE0',borderRadius:radius.pill},
});
