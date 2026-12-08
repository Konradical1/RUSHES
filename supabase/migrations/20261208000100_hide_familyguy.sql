-- Family Guy was removed from the engine (its characters and cloned voices can't be licensed): hide it from the app's genre list.
update public.genres set public = false where id = 'familyguy';
