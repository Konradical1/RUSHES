// The thirty days of shots, as the app ships them: what Home shows before the server's list has arrived, offline,
// or on a server without the `shots` table. The server's list (supabase/migrations/20261210000000_shots.sql seeded it,
// 20261210000100_shots_place.sql sets these words; Studio edits it) replaces this one whenever it can be read. Change
// both together: shots.test.ts fails when the newest migration and this list disagree.
// A thing, a place, a moment. The contest refuses faces, so no shot asks for a person. Konrad's wording rules: two to
// four words, easy on a normal day, nothing you must go out for, no superlatives, nothing personal or private.
// Labels are Vision's scene identifiers (VNClassifyImageRequest), checked against its list on 2026-12-09.
import type { ShotDay } from './shots.ts';

export const SHOTS: ShotDay[] = [
  { n: 0, shots: [{ words: 'something tiny', rule: null }, { words: 'a shady spot', rule: null }, { words: 'your 11 am', rule: { from: 11, to: 12 } }] },
  { n: 1, shots: [{ words: 'something yellow', rule: { color: 'yellow' } }, { words: 'inside something', rule: null }, { words: 'on the way', rule: null }] },
  { n: 2, shots: [{ words: 'something with wheels', rule: { labels: ['car', 'automobile', 'bicycle', 'vehicle', 'bus', 'truck', 'motorcycle', 'scooter', 'skateboard', 'stroller', 'wheel', 'suv', 'van', 'jeep', 'cart', 'shopping_cart', 'train'] } }, { words: 'the way out', rule: null }, { words: 'a happy accident', rule: null }] },
  { n: 3, shots: [{ words: 'something shiny', rule: null }, { words: 'a long view', rule: { labels: ['cityscape', 'skyscraper', 'mountain', 'ocean', 'lake'] } }, { words: 'your 4 pm', rule: { from: 16, to: 17 } }] },
  { n: 4, shots: [{ words: "something you'd never buy", rule: null }, { words: 'a dead end', rule: null }, { words: 'almost done', rule: null }] },
  { n: 5, shots: [{ words: 'two of a kind', rule: null }, { words: 'somewhere new', rule: null }, { words: 'a fresh start', rule: null }] },
  { n: 6, shots: [{ words: 'something striped', rule: null }, { words: 'somewhere tidy', rule: null }, { words: 'sunrise or sunset', rule: { labels: ['sunset_sunrise'] } }] },
  { n: 7, shots: [{ words: 'something pink', rule: { color: 'pink' } }, { words: 'a tiny space', rule: null }, { words: 'your morning drink', rule: { to: 12, labels: ['coffee', 'drink', 'mug', 'cup', 'tea_drink', 'juice', 'drinking_glass', 'smoothie', 'bottle'] } }] },
  { n: 8, shots: [{ words: 'something heavy', rule: null }, { words: 'any path', rule: { labels: ['path', 'trail', 'sidewalk', 'crosswalk'] } }, { words: 'back to it', rule: null }] },
  { n: 9, shots: [{ words: 'something handmade', rule: null }, { words: 'between two things', rule: null }, { words: 'before the first bite', rule: { from: 11, to: 15, labels: ['food', 'plate', 'bowl', 'sandwich', 'salad', 'pizza', 'hamburger', 'pasta', 'soup', 'tableware'] } }] },
  { n: 10, shots: [{ words: 'something purple', rule: { color: 'purple' } }, { words: 'a sunny spot', rule: null }, { words: 'a blur on purpose', rule: null }] },
  { n: 11, shots: [{ words: 'something that glows', rule: { labels: ['light', 'lamp', 'light_bulb', 'candle', 'fire', 'flame', 'sun', 'moon', 'lantern', 'fireworks', 'embers', 'spotlight', 'television', 'computer_monitor', 'traffic_light', 'christmas_decoration'] } }, { words: 'a place for one', rule: null }, { words: 'your 5 pm', rule: { from: 17, to: 18 } }] },
  { n: 12, shots: [{ words: 'something growing', rule: { labels: ['plant', 'tree', 'grass', 'flower', 'foliage', 'shrub', 'decorative_plant', 'garden', 'moss', 'ferns', 'cactus'] } }, { words: 'the view down', rule: null }, { words: 'a quick break', rule: null }] },
  // 13 to 19: the first week out, Thu 2026-12-10 to Wed 2026-12-16. The things and moments are Konrad's (2026-12-09); the
  // places came with the contest. Day one is all three found by the phone.
  { n: 13, shots: [{ words: 'something red', rule: { color: 'red' } }, { words: 'a window', rule: { labels: ['window'] } }, { words: 'your 3 pm', rule: { from: 15, to: 16 } }] },
  { n: 14, shots: [{ words: 'something taped together', rule: null }, { words: 'a way up', rule: { labels: ['stairs', 'escalator', 'elevator'] } }, { words: 'the weekend starting', rule: { from: 12, to: 24 } }] },
  { n: 15, shots: [{ words: 'your shoes', rule: { labels: ['shoes', 'footwear', 'sneaker', 'boot', 'sandal', 'loafer', 'high_heel', 'sock'] } }, { words: 'a quiet corner', rule: null }, { words: 'something loud', rule: null }] },
  { n: 16, shots: [{ words: 'the oldest thing here', rule: null }, { words: 'somewhere green', rule: { labels: ['garden', 'park', 'grass', 'tree', 'plant', 'decorative_plant', 'foliage', 'forest'] } }, { words: 'the last light', rule: { from: 16, to: 19 } }] },
  { n: 17, shots: [{ words: "what's on your desk", rule: null }, { words: 'where you wait', rule: null }, { words: 'your first step outside', rule: { to: 12, labels: ['outdoor', 'sky', 'street', 'sidewalk', 'road', 'driveway', 'garden', 'parking_lot'] } }] },
  { n: 18, shots: [{ words: 'something out of place', rule: null }, { words: 'a doorway', rule: { labels: ['door', 'portal', 'arch'] } }, { words: 'a boring minute', rule: null }] },
  { n: 19, shots: [{ words: 'a lazy holiday decoration', rule: { labels: ['christmas_decoration', 'candle', 'lantern'] } }, { words: 'where you eat', rule: { labels: ['dining_room', 'restaurant', 'tableware'] } }, { words: 'the sky', rule: { labels: ['sky', 'blue_sky', 'cloudy', 'sunset_sunrise', 'night_sky', 'moon', 'sun'] } }] },
  { n: 20, shots: [{ words: 'something green', rule: { color: 'green' } }, { words: 'a hiding spot', rule: null }, { words: 'morning light', rule: { to: 11 } }] },
  { n: 21, shots: [{ words: 'something fast', rule: null }, { words: 'a place to sit', rule: { labels: ['bench', 'chair', 'sofa', 'armchair', 'seat', 'folding_chair', 'swivel_chair'] } }, { words: 'a small win', rule: null }] },
  { n: 22, shots: [{ words: 'a stack of something', rule: null }, { words: 'above you', rule: null }, { words: 'a slow afternoon', rule: { from: 13, to: 18 } }] },
  { n: 23, shots: [{ words: 'something broken', rule: null }, { words: 'somewhere warm', rule: null }, { words: 'a long shadow', rule: null }] },
  { n: 24, shots: [{ words: 'something orange', rule: { color: 'orange' } }, { words: 'a hallway', rule: null }, { words: 'your breakfast', rule: { to: 11, labels: ['food', 'plate', 'bowl', 'cereal', 'coffee', 'pancake', 'fried_egg', 'scrambled_eggs', 'bagel', 'baked_goods', 'fruit', 'oatmeal', 'waffle', 'mug'] } }] },
  { n: 25, shots: [{ words: 'something wrapped', rule: { labels: ['gift'] } }, { words: 'under your feet', rule: null }, { words: 'the weather', rule: { labels: ['sky', 'blue_sky', 'cloudy', 'snow', 'storm', 'haze', 'sun', 'blizzard', 'rainbow', 'outdoor'] } }] },
  { n: 26, shots: [{ words: 'something soft', rule: { labels: ['pillow', 'stuffed_animals', 'sofa', 'textile', 'cat', 'dog', 'scarf', 'kitten'] } }, { words: 'a blank wall', rule: null }, { words: 'noon, exactly', rule: { from: 12, to: 13 } }] },
  { n: 27, shots: [{ words: 'something blue', rule: { color: 'blue' } }, { words: 'under a light', rule: { labels: ['lamp', 'lamppost', 'light', 'light_bulb', 'spotlight', 'chandelier'] } }, { words: 'the last minute', rule: null }] },
  { n: 28, shots: [{ words: 'something new', rule: null }, { words: 'behind you', rule: null }, { words: 'the quiet part', rule: null }] },
  { n: 29, shots: [{ words: 'something round', rule: null }, { words: 'a shortcut', rule: null }, { words: 'one second of nothing', rule: null }] },
];
