-- A profile's name is at most 80 characters (the app's NAME_MAX), as a guest's name on a booking already is
-- (create_booking: too_long). The app checks it on its screens; this holds the limit for any direct write too.
-- Repo audit (2026-11-25), smaller items.
set lock_timeout = '5s';

alter table profiles add constraint profiles_full_name_len check (full_name is null or char_length(full_name) <= 80);
