-- Plan 38: an old staff photo and a deleted business photo are queued for the storage clean-up by the database.
--
-- Storage allows 3 files in a staff folder and 12 in a business's (0024). The app removes the old file best effort
-- (setStaffPhoto, deletePhoto), but Storage's remove() reports a failure in its reply instead of throwing, so a failed
-- removal went unnoticed and the folder filled up. As pets do (0037 _queue_pet_photo), the database now queues the old
-- path in storage_cleanup (bucket 'photos'); the clean-up job (0040, Edge Function storage-cleanup) removes it. A path
-- the app already removed is fine: Storage lists only the files it removed now, the rest count as already gone, and
-- their rows are settled as done. The app's immediate removes stay.
set lock_timeout = '5s';

-- The old file of a staff member whose photo changes or is cleared, or who is deleted (also when their business goes).
create function _queue_staff_photo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.photo_path is not null then
    insert into storage_cleanup (bucket, path) values ('photos', old.photo_path) on conflict (path) do nothing;
  end if;
  return coalesce(new, old);
end $$;
create trigger queue_staff_photo_update after update of photo_path on staff
  for each row when (old.photo_path is distinct from new.photo_path) execute function _queue_staff_photo();
create trigger queue_staff_photo_delete after delete on staff
  for each row execute function _queue_staff_photo();

-- A deleted business photo's file (also when its business goes).
create function _queue_business_photo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into storage_cleanup (bucket, path) values ('photos', old.path) on conflict (path) do nothing;
  return old;
end $$;
create trigger queue_business_photo after delete on business_photos
  for each row execute function _queue_business_photo();

revoke all on function _queue_staff_photo() from public, anon, authenticated;
revoke all on function _queue_business_photo() from public, anon, authenticated;
