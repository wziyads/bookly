-- Storage clean-up job (Plan 16; spec privacy section, PDPL). Files whose rows are gone wait in storage_cleanup (0030;
-- the bucket since 0037): business and staff photos of deleted accounts and registrations, pet photos. Every 15
-- minutes a cron job asks the Edge Function storage-cleanup to remove a batch through the Storage API (Supabase may
-- refuse deleting Storage files from SQL). The function works as service_role, granted here what it needs (not left to
-- Supabase's default grants, which are going away): it reads the queue and settles each bucket's rows through
-- _cleanup_settle. Ready for keys, like SMS (0035): without the Vault secrets 'storage_cleanup_secret' and
-- 'project_url' nothing is called and the queue is kept. The function checks the same secret (its
-- STORAGE_CLEANUP_SECRET) in the header x-cleanup-secret; a call without it removes nothing.

-- Failed tries and the last short error code. A code never holds a path: a path always has a '/', which a code may
-- not contain. After 5 failed attempts a row is no longer tried (here and in the function); it stays for an admin.
-- An outage (Storage not answering, or a 5xx) keeps the code but uses no attempt. queued_at (0030) is when the row
-- was created.
alter table storage_cleanup
  add column attempts int not null default 0 check (attempts >= 0),
  add column last_error text check (last_error ~ '^[A-Za-z0-9_:-]{1,64}$');

grant select, update, delete on storage_cleanup to service_role;

-- The project's own address ('https://<project ref>.supabase.co'), for calling its Edge Functions: the Vault secret
-- 'project_url', as Supabase documents for scheduled functions; the database knows it from nowhere else. https with a
-- plain host name (and an optional port): no user@, no path, query or fragment. http only for a local address
-- (localhost, 127.0.0.1, *.localhost). Surrounding spaces and a trailing '/' are dropped; anything else gives null.
create function _project_url() returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v text := rtrim(btrim(coalesce(_secret('project_url'), ''), E' \t\r\n'), '/');
  label text := '[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?';
  port text := '(:[0-9]{1,5})?';
begin
  if v ~ ('^https://' || label || '(\.' || label || ')*' || port || '$')
     or v ~ ('^http://(localhost|127\.0\.0\.1|(' || label || '\.)+localhost)' || port || '$') then
    return v;
  end if;
  return null;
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

-- How the function settles a bucket's rows once Storage has answered: the rows done (removed, or already gone) are
-- deleted; each failed row ([{path, code, attempt}]) gets its code and, when attempt is true, one more attempt. Paths
-- travel in the request body as an array and JSON, never in a URL filter, so any character in a path is matched as it
-- is. All or nothing: a code the check refuses changes no row. Returns the number of rows changed.
create function _cleanup_settle(p_bucket text, p_done text[], p_failed jsonb default '[]') returns int
language plpgsql security definer set search_path = public as $$
declare
  v_deleted int;
  v_marked int;
begin
  delete from storage_cleanup c where c.bucket = p_bucket and c.path = any(coalesce(p_done, '{}'));
  get diagnostics v_deleted = row_count;
  update storage_cleanup c
     set last_error = coalesce(f.code, 'unknown'),
         attempts = c.attempts + case when coalesce(f.attempt, true) then 1 else 0 end
    from jsonb_to_recordset(coalesce(p_failed, '[]')) as f(path text, code text, attempt boolean)
   where c.bucket = p_bucket and c.path = f.path;
  get diagnostics v_marked = row_count;
  return v_deleted + v_marked;
end $$;

-- New business photo rows name a file the way Storage's policies accept one (0023's _photo_path_id): exactly
-- business/<business id>/<file>, nothing deeper. Only new rows are checked; existing rows keep their paths.
drop policy business_photos_insert on business_photos;
create policy business_photos_insert on business_photos for insert
  with check (is_business_owner(business_id) and path ~ ('^business/' || business_id::text || '/[^/]+$'));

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
revoke all on function _cleanup_settle(text, text[], jsonb) from public, anon, authenticated;
grant execute on function _cleanup_settle(text, text[], jsonb) to service_role;
