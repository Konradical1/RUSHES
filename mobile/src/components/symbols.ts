import type { AndroidSymbol, SFSymbol, SymbolViewProps } from 'expo-symbols';

/**
 * Every icon the app draws: its SF Symbol name (iOS), and the Material Symbol Android draws for it. expo-symbols draws
 * nothing on Android for an SF name alone, so an icon goes through <SymbolView> in components/Symbol and its name must
 * be a key here: a new one fails the typecheck until it has its Android twin. A name with `.fill` in it is drawn from
 * the filled Material face on Android (Symbol.android.tsx), so heart and heart.fill still differ.
 */
export const MATERIAL = {
  'arrow.counterclockwise': 'replay',
  'arrow.down.to.line': 'download',
  'arrow.right': 'arrow_forward',
  'arrow.triangle.2.circlepath.camera': 'cameraswitch',
  'arrow.up': 'arrow_upward',
  'bolt.fill': 'flash_on',
  'bolt.slash.fill': 'flash_off',
  'bubble.right.fill': 'chat_bubble',
  camera: 'photo_camera',
  checkmark: 'check',
  'checkmark.circle.fill': 'check_circle',
  'chevron.down': 'keyboard_arrow_down',
  'chevron.left': 'chevron_left',
  'chevron.right': 'chevron_right',
  circle: 'circle',
  ellipsis: 'more_horiz',
  'eye.slash.fill': 'visibility_off',
  'flame.fill': 'local_fire_department',
  heart: 'favorite',
  'heart.fill': 'favorite',
  'lock.fill': 'lock',
  'lock.open.fill': 'lock_open',
  magnifyingglass: 'search',
  'minus.circle': 'do_not_disturb_on',
  'music.note': 'music_note',
  pencil: 'edit',
  'photo.badge.plus': 'add_photo_alternate',
  'play.circle.fill': 'play_circle',
  'play.fill': 'play_arrow',
  plus: 'add',
  scope: 'my_location',
  'server.rack': 'dns',
  'speaker.slash.fill': 'volume_off',
  'speaker.wave.2.fill': 'volume_up',
  'square.and.arrow.up': 'share',
  'square.grid.2x2.fill': 'grid_view',
  star: 'star',
  'star.fill': 'star',
  'theatermasks.fill': 'theater_comedy',
  trash: 'delete',
  'trash.fill': 'delete',
  xmark: 'close',
} as const satisfies Partial<Record<SFSymbol, AndroidSymbol>>;

export type SymbolName = keyof typeof MATERIAL;
export type SymbolProps = Omit<SymbolViewProps, 'name'> & { name: SymbolName };
