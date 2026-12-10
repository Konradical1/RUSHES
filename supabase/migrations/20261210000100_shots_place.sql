-- The day's three become a thing, a place, a moment, for the photo contest (docs/superpowers/specs/2026-12-09-photo-contest-design.md).
-- The contest refuses photos with faces, so no shot asks for a person any more.
--   shots.place       the middle shot from now on; the contest's slot 1 (public.shot_words, 20261210000200_contest.sql).
--   shots.place_rule  how the phone recognises it: the same shape as thing_rule (mobile/src/lib/shots.ts Rule), never faces.
--   shots.person, person_rule  stay as they were: build 7 still reads them, new builds don't.
-- Every row's words and rules are set again from mobile/src/lib/shots-list.ts (shots.test.ts fails when the two disagree).
-- Rows 13 to 19 keep Konrad's things and moments; setting them again also brings a server seeded before his 2026-12-09
-- rewording up to date.

alter table public.shots add column place text, add column place_rule jsonb;

update public.shots s set thing = v.thing, thing_rule = v.thing_rule::jsonb, place = v.place, place_rule = v.place_rule::jsonb,
  moment = v.moment, moment_rule = v.moment_rule::jsonb
from (values
(0, 'something tiny', null, 'a shady spot', null, 'your 11 am', '{"from":11,"to":12}'),
(1, 'something yellow', '{"color":"yellow"}', 'inside something', null, 'on the way', null),
(2, 'something with wheels', '{"labels":["car","automobile","bicycle","vehicle","bus","truck","motorcycle","scooter","skateboard","stroller","wheel","suv","van","jeep","cart","shopping_cart","train"]}', 'the way out', null, 'a happy accident', null),
(3, 'something shiny', null, 'a long view', '{"labels":["cityscape","skyscraper","mountain","ocean","lake"]}', 'your 4 pm', '{"from":16,"to":17}'),
(4, 'something you''d never buy', null, 'a dead end', null, 'almost done', null),
(5, 'two of a kind', null, 'somewhere new', null, 'a fresh start', null),
(6, 'something striped', null, 'somewhere tidy', null, 'sunrise or sunset', '{"labels":["sunset_sunrise"]}'),
(7, 'something pink', '{"color":"pink"}', 'a tiny space', null, 'your morning drink', '{"to":12,"labels":["coffee","drink","mug","cup","tea_drink","juice","drinking_glass","smoothie","bottle"]}'),
(8, 'something heavy', null, 'any path', '{"labels":["path","trail","sidewalk","crosswalk"]}', 'back to it', null),
(9, 'something handmade', null, 'between two things', null, 'before the first bite', '{"from":11,"to":15,"labels":["food","plate","bowl","sandwich","salad","pizza","hamburger","pasta","soup","tableware"]}'),
(10, 'something purple', '{"color":"purple"}', 'a sunny spot', null, 'a blur on purpose', null),
(11, 'something that glows', '{"labels":["light","lamp","light_bulb","candle","fire","flame","sun","moon","lantern","fireworks","embers","spotlight","television","computer_monitor","traffic_light","christmas_decoration"]}', 'a place for one', null, 'your 5 pm', '{"from":17,"to":18}'),
(12, 'something growing', '{"labels":["plant","tree","grass","flower","foliage","shrub","decorative_plant","garden","moss","ferns","cactus"]}', 'the view down', null, 'a quick break', null),
-- 13 to 19: the first week out, Thu 2026-12-10 to Wed 2026-12-16.
(13, 'something red', '{"color":"red"}', 'a window', '{"labels":["window"]}', 'your 3 pm', '{"from":15,"to":16}'),
(14, 'something taped together', null, 'a way up', '{"labels":["stairs","escalator","elevator"]}', 'the weekend starting', '{"from":12,"to":24}'),
(15, 'your shoes', '{"labels":["shoes","footwear","sneaker","boot","sandal","loafer","high_heel","sock"]}', 'a quiet corner', null, 'something loud', null),
(16, 'the oldest thing here', null, 'somewhere green', '{"labels":["garden","park","grass","tree","plant","decorative_plant","foliage","forest"]}', 'the last light', '{"from":16,"to":19}'),
(17, 'what''s on your desk', null, 'where you wait', null, 'your first step outside', '{"to":12,"labels":["outdoor","sky","street","sidewalk","road","driveway","garden","parking_lot"]}'),
(18, 'something out of place', null, 'a doorway', '{"labels":["door","portal","arch"]}', 'a boring minute', null),
(19, 'a lazy holiday decoration', '{"labels":["christmas_decoration","candle","lantern"]}', 'where you eat', '{"labels":["dining_room","restaurant","tableware"]}', 'the sky', '{"labels":["sky","blue_sky","cloudy","sunset_sunrise","night_sky","moon","sun"]}'),
(20, 'something green', '{"color":"green"}', 'a hiding spot', null, 'morning light', '{"to":11}'),
(21, 'something fast', null, 'a place to sit', '{"labels":["bench","chair","sofa","armchair","seat","folding_chair","swivel_chair"]}', 'a small win', null),
(22, 'a stack of something', null, 'above you', null, 'a slow afternoon', '{"from":13,"to":18}'),
(23, 'something broken', null, 'somewhere warm', null, 'a long shadow', null),
(24, 'something orange', '{"color":"orange"}', 'a hallway', null, 'your breakfast', '{"to":11,"labels":["food","plate","bowl","cereal","coffee","pancake","fried_egg","scrambled_eggs","bagel","baked_goods","fruit","oatmeal","waffle","mug"]}'),
(25, 'something wrapped', '{"labels":["gift"]}', 'under your feet', null, 'the weather', '{"labels":["sky","blue_sky","cloudy","snow","storm","haze","sun","blizzard","rainbow","outdoor"]}'),
(26, 'something soft', '{"labels":["pillow","stuffed_animals","sofa","textile","cat","dog","scarf","kitten"]}', 'a blank wall', null, 'noon, exactly', '{"from":12,"to":13}'),
(27, 'something blue', '{"color":"blue"}', 'under a light', '{"labels":["lamp","lamppost","light","light_bulb","spotlight","chandelier"]}', 'the last minute', null),
(28, 'something new', null, 'behind you', null, 'the quiet part', null),
(29, 'something round', null, 'a shortcut', null, 'one second of nothing', null)
) as v(n, thing, thing_rule, place, place_rule, moment, moment_rule)
where s.n = v.n;
