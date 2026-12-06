// The camera roll is the one source of clips: the last N days' photos and videos from Photos, minus the ones the user
// took out (kept per day in AsyncStorage). Clips filmed in the app are saved to Photos, so they come back in here.
// expo-media-library 58's Query API: the legacy getAssetsAsync throws in SDK 58.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Asset, AssetField, getPermissionsAsync, MediaSubtype, MediaType, presentPermissionsPicker, Query, requestPermissionsAsync,
  type PermissionResponse,
} from 'expo-media-library';

import type { RollItem } from '@/data/types';
import { isoDate } from './rules';

/** 'limited': the user chose some photos only, and `pickMore()` lets them add to the choice. */
export type Access = 'all' | 'limited' | 'none' | 'undetermined';

const toAccess = (p: PermissionResponse): Access =>
  p.status === 'undetermined' ? 'undetermined' : !p.granted ? 'none' : p.accessPrivileges === 'limited' ? 'limited' : 'all';

export const getAccess = async () => toAccess(await getPermissionsAsync());
export const askAccess = async () => toAccess(await requestPermissionsAsync());
/** With limited access, opens iOS's picker to choose more. The store's library listener refreshes the roll after. */
export const pickMore = () => presentPermissionsPicker();

const KEY = 'rushes.removed.v1';
type Removed = Record<string, string[]>; // YYYY-MM-DD -> asset ids taken out of that day

async function readRemoved(): Promise<Removed> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}');
  } catch {
    return {}; // unreadable: show everything rather than nothing
  }
}

/** Photos and videos from the start of the day `days - 1` days ago until now, oldest first, minus removed ones. */
export async function load(days: number): Promise<RollItem[]> {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const [rows, removed] = await Promise.all([
    new Query()
      .within(AssetField.MEDIA_TYPE, [MediaType.IMAGE, MediaType.VIDEO])
      .gte(AssetField.CREATION_TIME, start.getTime())
      .orderBy({ key: AssetField.CREATION_TIME, ascending: true })
      .exeForMetadata(), // cheap: no file paths resolved. On iOS each id is already a ph:// address
    readRemoved(),
  ]);
  return rows.flatMap((r): RollItem[] =>
    r.creationTime == null || removed[isoDate(new Date(r.creationTime))]?.includes(r.id)
      ? []
      : [{
          id: r.id, uri: r.id.startsWith('ph://') ? r.id : `ph://${r.id}`, kind: r.mediaType === MediaType.VIDEO ? 'video' : 'photo', at: r.creationTime,
          duration: r.duration, mod: r.modificationTime,
          screen: !!r.mediaSubtypes?.some((s) => s === MediaSubtype.SCREENSHOT || s === MediaSubtype.SCREEN_RECORDING),
        }],
  );
}

// Writes go one after another, so two quick removals cannot overwrite each other.
let writing = Promise.resolve();

/** Leaves an item out of its day's reel. Only this phone remembers it; the photo stays in Photos. Keeps a week. */
export function remove(item: RollItem): Promise<void> {
  writing = writing.catch(() => {}).then(async () => {
    const weekAgo = isoDate(new Date(Date.now() - 7 * 86_400_000));
    const kept: Removed = Object.fromEntries(Object.entries(await readRemoved()).filter(([day]) => day >= weekAgo));
    const day = isoDate(new Date(item.at));
    kept[day] = [...(kept[day] ?? []), item.id];
    await AsyncStorage.setItem(KEY, JSON.stringify(kept));
  });
  return writing;
}

/** Saves a capture (the camera's file uri) to Photos, where the roll picks it up. */
export const save = (uri: string) => Asset.create(uri);
