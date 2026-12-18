// The camera roll is the one source of clips: the last N days' photos and videos from Photos, minus the ones the user
// took out (kept per day in AsyncStorage). Clips filmed in the app are saved to Photos, so they come back in here.
// expo-media-library 58's Query API: the legacy getAssetsAsync throws in SDK 58.
// Android reads no gallery (see "Android" below): its roll is what RUSHES shot and what was picked by hand.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import {
  Asset, AssetField, getPermissionsAsync, MediaSubtype, MediaType, presentPermissionsPicker, Query, requestPermissionsAsync,
  type PermissionResponse,
} from 'expo-media-library';

import { launchImageLibraryAsync, UIImagePickerPreferredAssetRepresentationMode } from 'expo-image-picker';

import type { RollItem } from '@/data/types';
import Photos from '../../modules/photos';
import { keep, KEEP_DAYS, keyOf, screenName, takenAt, type Kept } from './picked';
import { isoDate } from './rules';

const ANDROID = Platform.OS === 'android';

/** 'limited': the user chose some photos only, and `pickMore()` lets them add to the choice. */
export type Access = 'all' | 'limited' | 'none' | 'undetermined';

const toAccess = (p: PermissionResponse): Access =>
  p.status === 'undetermined' ? 'undetermined' : !p.granted ? 'none' : p.accessPrivileges === 'limited' ? 'limited' : 'all';

// Android is always 'limited': there is nothing to allow, and the app's "Pick more photos" opens the system photo picker.
export const getAccess = async (): Promise<Access> => (ANDROID ? 'limited' : toAccess(await getPermissionsAsync()));
export const askAccess = async (): Promise<Access> => (ANDROID ? 'limited' : toAccess(await requestPermissionsAsync()));
/**
 * With limited access, opens iOS's picker to choose more. The store's library listener refreshes the roll after. On
 * Android, the system photo picker: what it gives joins the roll, and the store loads the roll again.
 */
export const pickMore = (): Promise<void> => (ANDROID ? pickMoreAndroid() : presentPermissionsPicker());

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
export async function load(days: number): Promise<RollItem[]> {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  if (ANDROID) return loadAndroid(start.getTime());
  const [rows, removed] = await Promise.all([
    new Query()
      .within(AssetField.MEDIA_TYPE, [MediaType.IMAGE, MediaType.VIDEO])
      .gte(AssetField.CREATION_TIME, start.getTime())
      .orderBy({ key: AssetField.CREATION_TIME, ascending: true })
      .exeForMetadata(), // cheap: no file paths resolved. On iOS each id is already a ph:// address
    readRemoved(),
  ]);
  const out = new Set(Object.values(removed).flat()); // by id: Photos may date a saved reel by its own metadata
  const reel = (r: (typeof rows)[number]) => !!r.filename?.startsWith(REEL_FILE) || (r.mediaType === MediaType.VIDEO && savedReel(r.id));
  return rows.flatMap((r): RollItem[] =>
    r.creationTime == null || out.has(r.id) || reel(r)
      ? []
      : [{
          id: r.id, uri: r.id.startsWith('ph://') ? r.id : `ph://${r.id}`, kind: r.mediaType === MediaType.VIDEO ? 'video' : 'photo', at: r.creationTime,
          duration: r.duration, mod: r.modificationTime,
          screen: !!r.mediaSubtypes?.some((s) => s === MediaSubtype.SCREENSHOT || s === MediaSubtype.SCREEN_RECORDING),
        }],
  );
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
export async function save(uri: string): Promise<{ id: string }> {
  if (ANDROID) return saveAndroid(uri);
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
  if (ANDROID) return void (await toGallery(uri)); // not in the Android roll to begin with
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
  if (ANDROID) return pickAndroid(false);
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

// ---------- Android ----------
// Android lets RUSHES read no gallery: Google Play refuses READ_MEDIA_IMAGES and READ_MEDIA_VIDEO for an app like this.
// So the roll there is a list of its own (picked.ts): what RUSHES shot, saved to the gallery (an app may read back what
// it saved there itself), and what was picked in the system photo picker, which needs no permission. A pick is a copy,
// kept in the app's documents (the picker leaves it in the cache, which Android may empty) for KEEP_DAYS.

const MINE = 'rushes.roll.android.v1';
const PICKS = 'rushes-picks';
const SHOT = 'rushes-shot'; // captures the gallery could not take
const VIDEO = /\.(mp4|mov|m4v|3gp|webm|mkv)$/i; // the camera's own files, by their names

async function readMine(): Promise<Kept[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(MINE)) ?? '[]');
  } catch {
    return [];
  }
}

// One change at a time, like `writing`: two quick picks cannot overwrite each other.
let keeping: Promise<unknown> = Promise.resolve();

/** Adds `fresh` to the list (picked.ts keep), deletes the copies it no longer needs, and gives what each is in the roll. */
function remember(fresh: Kept[]): Promise<RollItem[]> {
  const run = keeping.catch(() => {}).then(async () => {
    const got = keep(await readMine(), fresh, Date.now());
    await AsyncStorage.setItem(MINE, JSON.stringify(got.mine));
    got.spare.forEach((k) => drop(k.item.uri));
    return got.items;
  });
  keeping = run;
  return run;
}

/** Deletes one of the app's own copies; what it saved to the gallery stays there. */
function drop(uri: string) {
  if (!uri.startsWith('file://')) return;
  try {
    new File(uri).delete();
  } catch {
    // gone already
  }
}

/** Moves a file into one of the app's documents folders, under its own name, and gives its new uri. */
function moveTo(folder: string, uri: string) {
  const dir = new Directory(Paths.document, folder);
  dir.create({ intermediates: true, idempotent: true });
  const file = new File(uri);
  file.moveSync(dir);
  return file.uri;
}

async function loadAndroid(start: number): Promise<RollItem[]> {
  const [mine, removed] = await Promise.all([readMine(), readRemoved()]);
  if (mine.some((k) => k.kept < Date.now() - KEEP_DAYS * 86_400_000)) remember([]).catch(() => {}); // the old copies go
  const out = new Set(Object.values(removed).flat());
  // Gone: deleted in the gallery, or the app's data cleared.
  return mine
    .flatMap((k) => (k.roll && k.item.at >= start && !out.has(k.item.id) && Photos.exists?.(k.item.id) !== false ? [k.item] : []))
    .sort((a, b) => a.at - b.at);
}

/** Into the gallery as a new item, the file deleted after. The gallery's own uri (content://). */
async function toGallery(uri: string) {
  const asset = await Asset.create(uri);
  drop(uri);
  return asset.id;
}

/**
 * A capture into the gallery and the roll. Android 10 and older let no app add to the gallery without the storage
 * permission, which RUSHES doesn't ask for (there it reads the whole gallery too): there the capture stays in the app's
 * own files instead, in the roll all the same.
 */
async function saveAndroid(uri: string): Promise<{ id: string }> {
  const video = VIDEO.test(uri);
  const d = Photos.describe(uri);
  const id = await toGallery(uri).catch(() => moveTo(SHOT, uri));
  const at = Date.now(); // as Photos dates a capture: when it was saved, so it is in for the shot it was filmed for
  await remember([{ item: { id, uri: id, kind: video ? 'video' : 'photo', at, duration: video && d ? Math.round(d.seconds * 1000) : null }, key: keyOf(d?.name, d?.bytes), kept: at, roll: true }]);
  return { id };
}

/**
 * The system photo picker, any day, several at once; null when cancelled. Each pick is the file's own copy, dated by
 * its own date (EXIF, a clip's), else its name's, else the pick (picked.ts takenAt). `roll`: into the roll too ("Pick
 * more photos"), not only for the day's added ones ("Add from camera roll"). One of RUSHES's own reels never joins the
 * roll, as on the iPhone (load).
 */
async function pickAndroid(roll: boolean): Promise<RollItem[] | null> {
  const got = await launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: 12, orderedSelection: true });
  if (got.canceled) return null;
  const now = Date.now();
  const fresh = got.assets.flatMap((a): Kept[] => {
    if (roll && a.fileName?.startsWith(REEL_FILE)) return [];
    try {
      const uri = moveTo(PICKS, a.uri);
      const d = Photos.describe(uri);
      const video = a.type === 'video';
      const item: RollItem = {
        id: uri, uri, kind: video ? 'video' : 'photo', at: takenAt(d?.at, a.fileName, now),
        duration: video ? (a.duration ?? (d ? Math.round(d.seconds * 1000) : null)) : null, screen: screenName(a.fileName),
      };
      return [{ item, key: keyOf(a.fileName, a.fileSize), kept: now, roll }];
    } catch {
      return []; // not a file it could keep (a full phone): left out
    }
  });
  try {
    return await remember(fresh);
  } catch (e) {
    fresh.forEach((k) => drop(k.item.uri));
    throw e;
  }
}

/** "Pick more photos": the picks join the roll; one from before the week it reaches joins today's reel instead. */
async function pickMoreAndroid() {
  const got = await pickAndroid(true);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 6); // the store's load(7)
  const old = (got ?? []).filter((i) => i.at < start.getTime());
  if (!old.length) return;
  const day = isoDate(new Date());
  const added = await loadAdded(day);
  await saveAdded(day, [...added, ...old.filter((i) => !added.some((a) => a.id === i.id))]);
}
