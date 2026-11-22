-- Storage clean-up job (Plan 16; spec privacy section, PDPL). Files whose rows are gone wait in storage_cleanup (0030;
-- the bucket since 0037): business and staff photos of deleted accounts and registrations, pet photos. Every 15
-- minutes a cron job asks the Edge Function storage-cleanup to remove a batch through the Storage API (Supabase may
-- refuse deleting Storage files from SQL). The function works as the service role (Supabase's default grants on
-- public tables; 0013 narrowed only anon and authenticated): it deletes the rows Storage confirms and marks the others.
-- Ready for keys, like SMS (0035): without the Vault secrets 'storage_cleanup_secret' and 'project_url' nothing is
-- called and the queue is kept. The function checks the same secret (its STORAGE_CLEANUP_SECRET) in the header
-- x-cleanup-secret; a call without it removes nothing.

-- Failed tries and the last short error code. A code never holds a path: a path always has a '/', which a code may
-- not contain. After 5 failed attempts a row is no longer tried (here and in the function); it stays for an admin.
-- queued_at (0030) is when the row was created.
alter table storage_cleanup
  add column attempts int not null default 0 check (attempts >= 0),
  add column last_error text check (last_error ~ '^[A-Za-z0-9_:-]{1,64}$');

-- The project's own address ('https://<project ref>.supabase.co'), for calling its Edge Functions: the Vault secret
-- 'project_url', as Supabase documents for scheduled functions; the database knows it from nowhere else. Null when it
-- is not set or is not a bare web address.
create function _project_url() returns text
language plpgsql stable security definer set search_path = public as $$
declare v text := rtrim(coalesce(_secret('project_url'), ''), '/');
begin
  return case when v ~ '^https?://[^/\s?#]+$' then v end;
end $$;

-- The job: wake storage-cleanup when there is something to remove. Returns the pg_net request id, or null when it
-- sent nothing (no secret, no project URL, nothing left to try). The request carries the secret only, never a path:
-- the function reads the queue itself.
create function _cleanup_post() returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_secret text := _secret('storage_cleanup_secret');
  v_url text := _project_url();
begin
  if v_secret is null or v_url is null then return null; end if;
  if not exists (select 1 from storage_cleanup where attempts < 5) then return null; end if;
  begin
    return net.http_post(
      url := v_url || '/functions/v1/storage-cleanup',
      body := '{}'::jsonb,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cleanup-secret', v_secret),
      timeout_milliseconds := 30000);
  exception when others then
    -- Not the error text: pg_net could repeat the header, and with it the secret.
    raise exception 'APP:cleanup_post_failed';
  end;
end $$;

-- Every 15 minutes. Where pg_cron is missing (the tests) this does nothing.
do $outer$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(j.jobname) from cron.job j where j.jobname = 'storage-cleanup';
    perform cron.schedule('storage-cleanup', '*/15 * * * *', 'select public._cleanup_post();');
  end if;
end
$outer$;

revoke all on function _project_url() from public, anon, authenticated;
revoke all on function _cleanup_post() from public, anon, authenticated;
