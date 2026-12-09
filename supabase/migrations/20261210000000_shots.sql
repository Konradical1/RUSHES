-- The day's three shots: a thing, a person, a moment, the same for everyone. Home shows them, the phone ticks them
-- off from the camera roll, friends see how many each other has, and the reel is told which clip is which.
--   shots         the list, one row per day of it. It goes round: a date's row is its days since 2026-01-01 modulo
--                 the number of rows (mobile/src/lib/shots.ts dayIndex), worked out on the phone from its own date.
--                 A rule says how the phone recognises the shot (shots.ts Rule); null: the person says which clip it is.
--   days.shots    which of today's three a person has, as bits (1 the thing, 2 the person, 4 the moment). Written by
--                 the phone beside clip_count, read by friends through profile_cards.shots_today.
--   days.shots_told  the one friendly "a friend got all three" push of the day went out to this person (functions/push,
--                 from a Database Webhook on public.days INSERT and UPDATE, set up in the dashboard).
--   jobs.shots    for the engine: [{"words": "something red", "n": 3}] with n the job item that is the shot (null: not got).

create table public.shots (
  n int primary key check (n >= 0),
  thing text not null,
  person text not null,
  moment text not null,
  thing_rule jsonb,
  person_rule jsonb,
  moment_rule jsonb
);
alter table public.shots enable row level security;
create policy "signed in" on public.shots for select to authenticated using (true);
grant select on public.shots to authenticated;
grant select, insert, update, delete on public.shots to service_role;

alter table public.days add column shots smallint not null default 0 check (shots between 0 and 7);
-- The push "a friend got all three, you are on 1 of 3" went to this person for this day: one a day at most (functions/push).
alter table public.days add column shots_told boolean not null default false;

create or replace view public.profile_cards with (security_invoker = true) as
select p.id, p.username, p.color, private.streak(p.id) as streak, coalesce(d.clip_count, 0) as clips_today,
  coalesce(d.shots, 0) as shots_today
from public.profiles p
left join public.days d on d.user_id = p.id and d.day = private.today(p.id);

alter table public.jobs add column shots jsonb;

-- The phone says which of a job's items are the day's shots, after the job exists and before the worker takes it.
create function public.set_job_shots(job uuid, shots jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(set_job_shots.shots) is distinct from 'array' or jsonb_array_length(set_job_shots.shots) > 3
     or length(set_job_shots.shots::text) > 600 then
    raise exception 'bad_shots';
  end if;
  update public.jobs j set shots = set_job_shots.shots
  where j.id = set_job_shots.job and j.user_id = (select auth.uid()) and j.status in ('uploading', 'queued');
end $$;
revoke execute on function public.set_job_shots(uuid, jsonb) from public, anon, service_role;
grant execute on function public.set_job_shots(uuid, jsonb) to authenticated;

-- The first thirty days, drafted 2026-12-09 for Konrad to read and change (Studio > Shots).
insert into public.shots (n, thing, thing_rule, person, person_rule, moment, moment_rule) values
(0, 'something red', '{"color":"red"}', 'someone laughing', '{"faces":1}', 'your view at 3 pm', '{"from":15,"to":16}'),
(1, 'something yellow', '{"color":"yellow"}', 'someone eating', '{"faces":1,"labels":["food","restaurant","dining_room","tableware","drink","pizza","hamburger","sandwich","pasta","salad","dessert"]}', 'where you are at noon', '{"from":12,"to":13}'),
(2, 'something green', '{"color":"green"}', 'the person next to you', '{"faces":1}', 'the first door you open', '{"labels":["door","portal","arch"]}'),
(3, 'something blue', '{"color":"blue"}', 'someone working hard', '{"faces":1}', 'your walk home', '{"from":15,"to":23,"labels":["street","sidewalk","road","path","outdoor","crosswalk","driveway","alley"]}'),
(4, 'something with wheels', '{"labels":["car","automobile","bicycle","vehicle","bus","truck","motorcycle","scooter","skateboard","stroller","wheel","suv","van","jeep","cart","shopping_cart","train"]}', 'someone you''d call first', '{"faces":1}', 'the sky right now', '{"labels":["sky","blue_sky","cloudy","sunset_sunrise","night_sky","moon","sun"]}'),
(5, 'something orange', '{"color":"orange"}', 'two people at once', '{"faces":2}', 'the last thing before bed', '{"from":21,"to":24}'),
(6, 'something alive that isn''t a person', '{"labels":["animal","dog","cat","bird","plant","tree","flower","insect","fish","canine","feline","mammal","shrub","grass","foliage"]}', 'someone you haven''t seen all week', '{"faces":1}', 'sunset, wherever you are', '{"labels":["sunset_sunrise"]}'),
(7, 'something pink', '{"color":"pink"}', 'someone mid-sentence', '{"faces":1}', 'your morning drink', '{"to":12,"labels":["coffee","drink","mug","cup","tea_drink","juice","drinking_glass","smoothie","bottle"]}'),
(8, 'something you''d never buy', null, 'a friend doing their thing', '{"faces":1}', 'the best five seconds of tonight', '{"from":18,"to":24}'),
(9, 'something purple', '{"color":"purple"}', 'someone who makes you laugh', '{"faces":1}', 'lunch, before you touch it', '{"from":11,"to":15,"labels":["food","plate","bowl","sandwich","salad","pizza","hamburger","pasta","soup","tableware"]}'),
(10, 'something older than you', null, 'someone concentrating', '{"faces":1}', 'the view out a window', '{"labels":["window"]}'),
(11, 'something that glows', '{"labels":["light","lamp","light_bulb","candle","fire","flame","sun","moon","lantern","fireworks","embers","spotlight","television","computer_monitor","traffic_light","christmas_decoration"]}', 'someone on their phone', '{"labels":["phone"]}', 'where you are at 6 pm', '{"from":18,"to":19}'),
(12, 'something growing', '{"labels":["plant","tree","grass","flower","foliage","shrub","decorative_plant","garden","moss","ferns","cactus"]}', 'yourself, no posing', '{"faces":1}', 'the first thing you see outside', '{"labels":["outdoor","sky","street","sidewalk","road","driveway","garden","parking_lot"]}'),
-- 13 to 19: the first week out, Thu 2026-12-10 to Wed 2026-12-16.
(13, 'something red', '{"color":"red"}', 'someone mid-bite', '{"faces":1,"labels":["food","restaurant","dining_room","tableware","drink","pizza","hamburger","sandwich","pasta","salad","dessert"]}', 'the best five seconds of tonight', '{"from":18,"to":24}'),
(14, 'the worst thing in your fridge', null, 'someone who''s done with this week', '{"faces":1}', 'the moment your weekend starts', '{"from":12,"to":24}'),
(15, 'something that cost too much', null, 'someone losing at something', '{"faces":1}', 'the loudest five seconds of your day', null),
(16, 'something you keep meaning to clean', null, 'someone doing absolutely nothing', '{"faces":1}', 'the last light of the weekend', '{"from":16,"to":19}'),
(17, 'something that sums up Monday', null, 'someone not awake yet', '{"faces":1,"to":12}', 'your first step outside', '{"to":12,"labels":["outdoor","sky","street","sidewalk","road","driveway","garden","parking_lot"]}'),
(18, 'something that shouldn''t be where it is', null, 'someone taking it way too seriously', '{"faces":1}', 'the most boring minute of your day', null),
(19, 'the laziest holiday decoration around', '{"labels":["christmas_decoration","candle","lantern"]}', 'two people who are up to something', '{"faces":2}', 'the sky, at its best today', '{"labels":["sky","blue_sky","cloudy","sunset_sunrise","night_sky","moon","sun"]}'),
(20, 'something fast', null, 'someone smiling at you', '{"faces":1}', 'the first light of your day', '{"to":10}'),
(21, 'something green', '{"color":"green"}', 'someone''s hands at work', null, 'where your shoes are right now', '{"labels":["shoes","footwear","sneaker","boot","sandal","loafer","high_heel","sock"]}'),
(22, 'a book or a screen you''re stuck in', '{"labels":["book","laptop","computer","television","phone","computer_monitor","bookshelf","magazine","newspaper","videogame","printed_page"]}', 'someone taller than you', '{"faces":1}', 'your 5 pm', '{"from":17,"to":18}'),
(23, 'something pink', '{"color":"pink"}', 'a group, any group', '{"faces":3}', 'the sky again, but different', '{"labels":["sky","blue_sky","cloudy","sunset_sunrise","night_sky","moon","sun"]}'),
(24, 'something broken', null, 'someone you live with', '{"faces":1}', 'breakfast', '{"to":11,"labels":["food","plate","bowl","cereal","coffee","pancake","fried_egg","scrambled_eggs","bagel","baked_goods","fruit","oatmeal","waffle","mug"]}'),
(25, 'something yellow', '{"color":"yellow"}', 'someone far away', '{"labels":["people","adult","teen","child","crowd"]}', 'the weather', '{"labels":["sky","blue_sky","cloudy","snow","storm","haze","sun","blizzard","rainbow","outdoor"]}'),
(26, 'something soft', '{"labels":["pillow","bedding","stuffed_animals","sofa","textile","cat","dog","bed","scarf","kitten"]}', 'someone dancing, or close to it', '{"faces":1}', 'noon, exactly', '{"from":12,"to":13}'),
(27, 'something blue', '{"color":"blue"}', 'someone you owe a text', '{"faces":1}', 'a door you walked through', '{"labels":["door","portal","arch"]}'),
(28, 'something you''re wearing', '{"labels":["clothing","shoes","footwear","jacket","hat","jeans","hoodie","sneaker","sunglasses","watch","jewelry","boot","scarf","beanie","eyeglasses"]}', 'someone surprised you''re filming', '{"faces":1}', 'the last light', '{"from":16,"to":20}'),
(29, 'something red', '{"color":"red"}', 'everyone you''re with', '{"faces":2}', 'one second of nothing', null);
