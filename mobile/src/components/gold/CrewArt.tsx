import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Picker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient as Gradient, Path, Rect, Stop } from 'react-native-svg';
import { mediaLinks, type CrewArt } from '@/data/gold';
import { useStore } from '@/data/store';

export const illustrations = {
  alpine: ['Summit', '#3956bc', '#ffaf91'],
  swell: ['High tide', '#2f9dab', '#ffe599'],
  dusk: ['Afterglow', '#6c3993', '#ff915d'],
  rally: ['Pole position', '#fc5626', '#ffa838'],
  orbit: ['Orbit', '#17143f', '#7444bd'],
  desert: ['Red rock', '#ff9764', '#ffdd84'],
} as const;
export const photographs = {
  friends: require('../../../assets/gold/crew.jpg'),
  surf: require('../../../assets/gold/wave.jpg'),
  sunset: require('../../../assets/gold/sunset.jpg'),
  court: require('../../../assets/gold/court.jpg'),
};

// One landscape for both a circular crop and a wide banner. Keep the subject in the middle third.
function Landscape({ art }: { art: keyof typeof illustrations }) {
  const id = useId().replace(/[^a-z0-9]/gi, '');
  const [, sky, haze] = illustrations[art];
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 400 190" preserveAspectRatio="xMidYMid slice">
      <Defs>
        <Gradient id={id} x1="0" y1="0" x2="0%" y2="100%">
          <Stop offset="0" stopColor={sky} />
          <Stop offset="85%" stopColor={haze} />
        </Gradient>
      </Defs>
      <Rect width={400} height={190} fill={'url(#' + id + ')'} />
      {art === 'alpine' && (
        <>
          <Circle cx={242} cy={64} r={40} fill="#ffdeac" />
          <Path d="M0 82L60 40 132 118 186 76 260 125 324 52 400 121V190H0Z" fill="#7e72b6" />
          <Path d="M-10 174L99 95 141 115 204 39 282 121 335 82 410 144V195H0Z" fill="#273f84" />
          <Path d="M204 39L199 85 234 124 183 103 148 150 67 189 137 119Z" fill="#465ddb" />
          <Path d="M204 39L243 80 219 68 208 77 200 61 189 78 177 76 155 98Z" fill="#fff6ea" />
          <Path d="M0 95L92 132 222 162 285 134 399 98V190H0Z" fill="#181c54" />
          {[12, 34, 59, 87, 114, 292, 320, 342, 356, 381].map((x, i) => (
            <Path
              key={x}
              transform={'translate(' + x + ' ' + (95 + (i % 3) * 12) + ')'}
              d="M0 -33L-14 1H-8L-20 28H-9L-27 59H24L10 27H17L6 0H13Z"
              fill="#171b50"
            />
          ))}
        </>
      )}
      {art === 'swell' && (
        <>
          <Circle cx={206} cy={66} r={46} fill="#ffe4a1" />
          <Path d="M0 110Q89 87 189 111T400 94V190H0Z" fill="#0a94a2" />
          <Path
            d="M0 138C102 174 117 12 225 38C269 47 263 81 245 82Q249 57 220 64C177 74 208 168 400 95V190H0Z"
            fill="#164486"
          />
          <Path
            d="M0 133C107 161 124 4 230 33Q271 44 258 81Q249 62 243 83Q238 58 213 73C173 96 251 177 400 89V108Q280 170 216 125C167 91 202 37 241 58C198 30 146 83 120 116Q76 159 0 150Z"
            fill="#fbf7d9"
          />
          <Path
            d="M0 160Q115 177 157 88Q118 196 0 179ZM98 190Q153 155 181 94Q171 156 147 190ZM181 190L190 140Q251 209 400 118V190Z"
            fill="#36c6c1"
          />
          {[140, 156, 182, 196, 223, 256, 263, 283].map((x, i) => (
            <Circle key={x} cx={x} cy={26 + 9 * (i % 4)} r={(i % 3) + 1.5} fill="#fff4d1" />
          ))}
        </>
      )}
      {art === 'dusk' && (
        <>
          <Circle cx={200} cy={79} r={55} fill="#ffd77e" />
          {[76, 87, 98, 109, 120].map((y, i) => (
            <Rect key={y} x={140} y={y} width={120} height={i + 1.4} fill="#fe9872" />
          ))}
          <Path d="M0 97L37 84 100 107 125 86 170 119 235 109 288 71 354 91 400 62V190H0Z" fill="#9b426f" />
          <Path d="M0 132L75 96 210 143 332 98 400 112V190H0Z" fill="#4f275d" />
          <Path d="M177 190L195 142 201 136 207 142 279 190Z" fill="#eb785f" />
          <Path d="M0 190V119L173 150 214 190ZM400 114L238 146 329 190H400Z" fill="#281938" />
          {[0, 1].map((i) => (
            <Path
              key={i}
              transform={i ? 'translate(263 66) scale(-.72 .72)' : 'translate(119 45)'}
              d="M0 110Q18 70 6 13L-28 39Q-24 13 0 10L-37 7Q-20 -12 4 3Q-13 -24 -29 -21Q-9 -35 9 -6Q20 -28 42 -18Q16 -11 15 1Q44 -15 58 13L20 11Q45 20 40 46Q27 23 12 16Q23 57 10 110Z"
              fill="#271536"
            />
          ))}
        </>
      )}
      {art === 'orbit' && (
        <>
          {Array.from({ length: 62 }, (_, i) => (
            <Circle key={i} cx={(i * 83) % 400} cy={(i * i * 7) % 187} r={i % 6 === 0 ? 1.65 : 0.65} fill="#fff5b9" />
          ))}
          <G rotation="-24" origin="200,93">
            <Ellipse cx={200} cy={93} rx={119} ry={23} stroke="#ffb6e2" strokeWidth={9} fill="none" />
            <Circle cx={200} cy={93} r={62} fill="#ff865d" />
            <Path d="M143 69Q200 27 257 69Q237 31 200 31Q158 32 143 69" fill="#ffcf78" />
            <Path d="M139 105Q197 84 261 105Q252 155 200 155Q148 154 139 105" fill="#f43f85" />
            <Path d="M81 93a119 23 0 0 0 238 0" stroke="#ffe2b0" strokeWidth={9} fill="none" />
          </G>
          <Path d="M291 23l4 13 13 4-13 4-4 13-4-13-13-4 13-4Z" fill="#fff2cb" />
        </>
      )}
      {art === 'desert' && (
        <>
          <Circle cx={189} cy={76} r={58} fill="#fff0a6" />
          <Path d="M0 121L126 110 155 54 171 54 180 81 197 93 214 106 281 88 400 54V190H0Z" fill="#e46b36" />
          <Path
            d="M145 102L160 55 171 54 177 93 217 125ZM210 142L229 86 250 82 260 25 293 23 323 119 400 116V190Z"
            fill="#ac382a"
          />
          <Path d="M0 110Q181 183 400 110V190H0Z" fill="#682834" />
          <Path
            d="M119 162V102Q119 93 126 93Q133 93 133 101V121Q147 121 147 106V97Q152 91 156 97V110Q156 133 133 133V167ZM119 143Q95 143 95 127V113Q100 105 105 113V125Q105 132 119 132Z"
            fill="#472337"
          />
        </>
      )}
      {art === 'rally' && (
        <>
          <G rotation="-18" origin="200,90">
            <Rect x={-60} y={49} width={520} height={86} fill="#fff2d5" />
            {Array.from({ length: 80 }, (_, i) => (
              <Rect
                key={i}
                x={-200 + (i % 20) * 43 + (Math.floor(i / 20) % 2) * 21.5}
                y={49 + Math.floor(i / 20) * 21.5}
                width={21.5}
                height={21.5}
                fill="#2b1c30"
              />
            ))}
          </G>
          <Circle cx={200} cy={92} r={63} fill="#261a32" />
          <Circle cx={200} cy={92} r={56} fill="#ff6028" stroke="#fff1d1" strokeWidth={3} />
          <Path d="M219 42L161 100H194L177 144 240 80H206Z" fill="#fff3c6" />
        </>
      )}
    </Svg>
  );
}

export function useMedia(ids: (string | null)[]) {
  const key = ids.filter(Boolean).join(',');
  const { me } = useStore();
  const [links, setLinks] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!key) return;
    let alive = true;
    const load = async () => {
      const batch = Array.from(new Set(key.split(',')));
      const next: Record<string, string> = {};
      for (let i = 0; i < batch.length; i += 24) {
        Object.assign(next, await mediaLinks(batch.slice(i, i + 24)));
        if (!alive) return;
      }
      setLinks(next);
    };
    void load().catch(() => {});
    const interval = setInterval(() => void load().catch(() => {}), 240000);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, [key, me.id]);
  return links;
}
export function Artwork({
  item,
  links = {},
  uri,
  children,
}: {
  item: CrewArt;
  links?: Record<string, string>;
  uri?: string;
  children?: ReactNode;
}) {
  const source = uri || (item.cover && links[item.cover]);
  return (
    <>
      {Object.hasOwn(illustrations, item.art) ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Landscape art={item.art as keyof typeof illustrations} />
        </View>
      ) : (
        <Image
          source={photographs[item.art as keyof typeof photographs] ?? photographs.friends}
          contentFit="cover"
          style={StyleSheet.absoluteFill}
        />
      )}
      {!!source && (
        <Image source={source} cachePolicy="memory" transition={140} contentFit="cover" style={StyleSheet.absoluteFill} />
      )}
      {children}
    </>
  );
}
export function Shade() {
  return (
    <LinearGradient style={StyleSheet.absoluteFill} colors={['#0B071000', '#0B071024', '#0B0710E0']} locations={[0, 0.35, 1]} />
  );
}
export async function chooseImage(camera: boolean) {
  try {
    if (camera && !(await Picker.requestCameraPermissionsAsync()).granted) {
      Alert.alert('Allow camera access in Settings to take a photo.');
      return;
    }
    const result = await (camera ? Picker.launchCameraAsync : Picker.launchImageLibraryAsync)({
      mediaTypes: ['images'],
      quality: 0.95,
    });
    if (!result.canceled) return result.assets[0];
  } catch {
    Alert.alert('Couldn’t open that photo. Try another.');
  }
}
export async function pickPhoto(camera: boolean) {
  const src = await chooseImage(camera);
  if (!src) return;
  try {
    const job = ImageManipulator.manipulate(src.uri);
    job.resize(src.width > src.height ? { width: 1200 } : { height: 1200 });
    const shot = await job.renderAsync();
    return (await shot.saveAsync({ format: SaveFormat.JPEG, compress: 0.78 })).uri;
  } catch {
    Alert.alert('Couldn’t prepare your shot. Try another photo.');
  }
}
export async function cropBanner(src: Picker.ImagePickerAsset, position: number) {
  const width = Math.min(src.width, src.height * 2),
    height = Math.min(src.height, Math.round(width / 2));
  const shot = await ImageManipulator.manipulate(src.uri)
    .crop({
      originX: Math.floor((src.width - width) * position),
      originY: Math.floor((src.height - height) * position),
      width,
      height,
    })
    .resize({ width: Math.min(width, 1440) })
    .renderAsync();
  return (await shot.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 })).uri;
}
