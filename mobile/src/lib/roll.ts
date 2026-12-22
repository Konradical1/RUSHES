// One timeline for iOS library assets and the current account’s app-only camera pictures.
// expo-media-library 58's Query API: the legacy getAssetsAsync throws in SDK 58.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import {
  Asset, AssetField, getPermissionsAsync, MediaSubtype, MediaType, presentPermissionsPicker, Query, requestPermissionsAsync,
  type PermissionResponse,
} from 'expo-media-library';

import { launchImageLibraryAsync, UIImagePickerPreferredAssetRepresentationMode } from 'expo-image-picker';

import type { RollItem } from '@/data/types';
import Photos from '../../modules/photos';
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

/**
 * Photos and videos from the start of the day `days - 1` days ago until now, oldest first, minus removed ones and
 * RUSHES's own reels saved back to Photos (saved from a file named rushes-*, by Save to Photos or by the share sheet's
 * Save Video), so the next reel is never made of the last one.
 */
export async function load(days: number, owner: string, library: boolean): Promise<RollItem[]> {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const [rows, removed, local] = await Promise.all([
    library ? new Query()
      .within(AssetField.MEDIA_TYPE, [MediaType.IMAGE, MediaType.VIDEO])
      .gte(AssetField.CREATION_TIME, start.getTime())
      .orderBy({ key: AssetField.CREATION_TIME, ascending: true })
      .exeForMetadata() : [], // cheap: no file paths resolved. On iOS each id is already a ph:// address
    readRemoved(),
    owner ? Photos.keptPictures(owner, start.getTime()) : [],
  ]);
  const out = new Set(Object.values(removed).flat()); // by id: Photos may date a saved reel by its own metadata
  const reel = (r: (typeof rows)[number]) => !!r.filename?.startsWith(REEL_FILE) || (r.mediaType === MediaType.VIDEO && savedReel(r.id));
  const items = rows.flatMap((r): RollItem[] =>
    r.creationTime == null || out.has(r.id) || reel(r)
      ? []
      : [{
          id: r.id, uri: r.id.startsWith('ph://') ? r.id : `ph://${r.id}`, kind: r.mediaType === MediaType.VIDEO ? 'video' : 'photo', at: r.creationTime,
          duration: r.duration, mod: r.modificationTime,
          screen: !!r.mediaSubtypes?.some((s) => s === MediaSubtype.SCREENSHOT || s === MediaSubtype.SCREEN_RECORDING),
        }],
  );
  for (const item of local) {
    if (!out.has(item.id)) items.push({ ...item, kind: 'photo', duration: null, mod: item.at });
  }
  return local.length ? items.sort((a, b) => a.at - b.at) : items;
}

// Whether a video was saved from one of RUSHES's reel files, by its original file name: Photos often renames what it is
// given (IMG_…). Asked of the module once per video, since that name never changes.
const reels = new Map<string, boolean>();
function savedReel(id: string) {
  let is = reels.get(id);
  if (is === undefined) reels.set(id, (is = !!Photos.describe(id)?.name?.startsWith(REEL_FILE)));
  return is;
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

/** Saves a capture (the camera's file uri) to Photos, where the roll picks it up, then deletes the app's own copy. */
export async function save(uri: string) {
  const asset = await Asset.create(uri);
  try {
    new File(uri).delete(); // Photos has its own now. Not saved: the file stays for a retry.
  } catch {}
  return asset;
}

/** What a reel's file is called on the phone (`${REEL_FILE}2026-12-08.mp4`), and so in Photos once saved. */
export const REEL_FILE = 'rushes-';

/** Saves one of RUSHES's reels (a file named REEL_FILE…) to Photos, and leaves it out of the roll as well. */
export async function saveReel(uri: string) {
  const asset = await save(uri);
  await remove({ id: asset.id, uri: asset.id, kind: 'video', at: Date.now(), duration: null });
}

// ---------- added from other days ----------
// For thin days: photos and videos picked by hand from anywhere in the camera roll join that day's reel, whatever day
// they were taken. Kept for the day they were added on only (a new day starts empty).

const ADDED = 'rushes.added.v1';

/** The items added to `day`'s reel (YYYY-MM-DD), in the order they were added. */
export async function loadAdded(day: string): Promise<RollItem[]> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(ADDED)) ?? 'null') as { day: string; items: RollItem[] } | null;
    return saved?.day === day ? saved.items : [];
  } catch {
    return [];
  }
}

export const saveAdded = (day: string, items: RollItem[]) => AsyncStorage.setItem(ADDED, JSON.stringify({ day, items }));

// ---------- chosen by hand ----------
// The style pick's "choose" sheet: an item of the day tapped in (true) or out (false), over the even spread's own pick.
// Kept for the day it was chosen on only, like the added ones.

const CHOSEN = 'rushes.chosen.v1';

export async function loadChosen(day: string): Promise<Record<string, boolean>> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(CHOSEN)) ?? 'null') as { day: string; ids: Record<string, boolean> } | null;
    return saved?.day === day ? saved.ids : {};
  } catch {
    return {};
  }
}

export const saveChosen = (day: string, ids: Record<string, boolean>) => AsyncStorage.setItem(CHOSEN, JSON.stringify({ day, ids }));

/**
 * iOS's photo picker, any day, several at once. Null when cancelled. Items Photos cannot name (no asset id: the picker
 * was given no library access) are left out, since the make reads every item straight from Photos.
 */
export async function pickFromRoll(): Promise<RollItem[] | null> {
  const got = await launchImageLibraryAsync({
    mediaTypes: ['images', 'videos'],
    allowsMultipleSelection: true,
    selectionLimit: 12,
    orderedSelection: true,
    // Only the asset id is used: Current skips transcoding a video the make exports again from Photos anyway.
    preferredAssetRepresentationMode: UIImagePickerPreferredAssetRepresentationMode.Current,
  });
  if (got.canceled) return null;
  const items = await Promise.all(
    got.assets.map(async (a): Promise<RollItem | null> => {
      if (!a.assetId) return null;
      const id = a.assetId.startsWith('ph://') ? a.assetId : `ph://${a.assetId}`;
      const at = await new Asset(id).getCreationTime().catch(() => null);
      if (at == null) return null; // RUSHES can't read it (Photos set to Limited): a blank card otherwise
      return { id, uri: id, kind: a.type === 'video' ? 'video' : 'photo', at, duration: a.duration ?? null };
    }),
  );
  return items.filter((i): i is RollItem => !!i);
}
