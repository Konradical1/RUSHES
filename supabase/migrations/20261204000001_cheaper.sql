-- The free credits ($199 on 2026-12-04) should last a month: $7 a day instead of $25.
-- A reel now costs about 15 cents (only the best 10 items of a big roll are studied, most clip frames are sent small, a remake reuses
-- the day's notes), so $7 is still about 45 reels a day.
update public.settings set value = '7' where key = 'daily_usd_cap';
-- What an item costs to study, for the estimate of a job that is still queued or running: 2 cents now, not 3.5.
update public.settings set value = '0.02' where key = 'est_usd_per_item';
