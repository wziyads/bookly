-- Booking SMS through Unifonic (Plan 11, spec §8.9, §13). When the Unifonic AppSid is in Supabase Vault
-- ('unifonic_app_sid'; optional 'sms_sender', default Bookly), dispatch_notifications sends its sms rows through pg_net
-- and collect_sms_results() reads Unifonic's replies; a refused send is tried again twice, five minutes apart, then
-- failed with Unifonic's error code. Without the key every sms row is 'recorded', exactly as before (0027). With it,
-- rows queued before the key was created and the test-number range (+96650000XXXX) are skipped, never sent.
-- No phone number, message text or key is ever written to last_error.

alter table notifications add column sms_request bigint;

-- A Vault secret by name; null when it is not set, or where Vault is not installed (the tests). Any other error
-- (Vault there but failing) is raised, so the dispatcher's run rolls back and the messages wait for the next minute.
create function _secret(p_name text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  select s.decrypted_secret into v from vault.decrypted_secrets s where s.name = p_name limit 1;
  return nullif(v, '');
exception when undefined_table or invalid_schema_name or undefined_function then
  return null;
end $$;

-- When that secret was created: SMS rows queued before it (test bookings, reminders) are never sent.
create function _secret_since(p_name text) returns timestamptz
language plpgsql stable security definer set search_path = public as $$
declare v timestamptz;
begin
  select s.created_at into v from vault.decrypted_secrets s where s.name = p_name and coalesce(s.decrypted_secret, '') <> '' limit 1;
  return v;
exception when undefined_table or invalid_schema_name or undefined_function then
  return null;
end $$;

-- The only place that talks to Unifonic (pg_net on the live project). pg_net posts a JSON body only, so the fields go
-- as URL parameters, a form Unifonic documents for this endpoint. p_recipient is international digits, no + or 00.
create function _sms_post(p_recipient text, p_body text) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_key text := _secret('unifonic_app_sid');
begin
  if v_key is null then raise exception 'APP:sms_not_configured'; end if;
  return net.http_post(
    url := 'https://el.cloud.unifonic.com/rest/SMS/messages',
    body := '{}'::jsonb,
    params := jsonb_build_object('AppSid', v_key, 'SenderID', coalesce(_secret('sms_sender'), 'Bookly'),
                                 'Recipient', p_recipient, 'Body', p_body, 'responseType', 'JSON'),
    headers := '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb,
    timeout_milliseconds := 10000);
end $$;

-- 0027's dispatcher; only the sms branch changes: with the key, send through Unifonic and wait for the reply.
create or replace function dispatch_notifications(p_limit int default 100) returns int
language plpgsql security definer set search_path = public as $$
declare
  r notifications%rowtype;
  t record;
  tokens text[];
  msgs jsonb;
  extra jsonb;
  req bigint;
  handled int := 0;
  sms_on boolean := _secret('unifonic_app_sid') is not null;
  sms_since timestamptz := _secret_since('unifonic_app_sid');
begin
  for r in
    update notifications set status = 'sending', attempts = attempts + 1, claimed_at = now()
     where id in (select x.id from notifications x where x.status = 'queued' and x.send_after <= now()
                   order by x.send_after, x.created_at limit p_limit for update skip locked)
    returning *
  loop
    handled := handled + 1;
    begin
      select * into t from _notif_text(r.id, now());
      if not found or t.body is null then
        update notifications set status = 'skipped', last_error = 'not_current' where id = r.id;
        continue;
      end if;
      if r.channel = 'sms' then
        if not sms_on then
          -- No Unifonic key yet: keep the text so it can be checked, and send nothing.
          update notifications set status = 'recorded', body = t.body, sent_at = now() where id = r.id;
          continue;
        end if;
        if r.created_at < sms_since then
          -- Queued before the key was set (test bookings, old reminders): never sent.
          update notifications set status = 'skipped', last_error = 'before_sms_launch', body = t.body where id = r.id;
          continue;
        end if;
        if r.phone ~ '^\+96650000[0-9]{4}$' then
          -- The range the development sign-in numbers come from; those numbers may belong to real people.
          update notifications set status = 'skipped', last_error = 'test_number', body = t.body where id = r.id;
          continue;
        end if;
        if r.phone is null or r.phone !~ '^\+9665[0-9]{8}$' then
          update notifications set status = 'failed', last_error = 'invalid_phone', body = t.body where id = r.id;
          continue;
        end if;
        begin
          req := _sms_post(substr(r.phone, 2), t.body);
        exception when others then
          -- Tried again like a refused send. Not the error text: it could carry the number, the text or the key.
          update notifications set body = t.body where id = r.id;
          perform _retry_sms(r.id, 'sms_post_failed');
          continue;
        end;
        update notifications set sms_request = req, body = t.body where id = r.id;
        continue;
      end if;
      tokens := array(select p.token from push_tokens p where p.user_id = r.user_id order by p.updated_at desc limit 100);
      if cardinality(tokens) = 0 then
        update notifications set status = 'skipped', last_error = 'no_token', body = t.body where id = r.id;
        continue;
      end if;
      -- Business messages say which business, so the app can switch to it before opening the screen.
      extra := case when r.kind in ('new_booking', 'cancelled_by_customer', 'daily_agenda') and r.business_id is not null
                    then jsonb_build_object('business', r.business_id) else '{}'::jsonb end;
      select jsonb_agg(jsonb_build_object('to', tok, 'title', t.title, 'body', t.body, 'sound', 'default',
                                          'data', jsonb_build_object('open', t.open) || extra) order by o)
        into msgs from unnest(tokens) with ordinality as u(tok, o);
      -- One request per notification: a request Expo refuses then fails only this notification.
      req := _http_post('https://exp.host/--/api/v2/push/send', msgs);
      insert into push_messages (request_id, idx, notification_id, token)
      select req, (o - 1)::int, r.id, tok from unnest(tokens) with ordinality as u(tok, o);
      update notifications set push_request = req, body = t.body where id = r.id;
    exception when others then
      -- One broken row must not stop every other notification, every minute.
      update notifications set status = 'failed', last_error = left(sqlerrm, 200) where id = r.id;
    end;
  end loop;
  return handled;
end $$;

-- A send that did not go through: try again in five minutes, three attempts in all.
create function _retry_sms(p_id uuid, p_error text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update notifications
     set status = case when attempts < 3 then 'queued' else 'failed' end,
         send_after = case when attempts < 3 then now() + interval '5 minutes' else send_after end,
         sms_request = null, last_error = p_error
   where id = p_id and status = 'sending';
end $$;

-- Unifonic answers {"success": true|false, "errorCode": "ER-00", "message": …, "data": {"MessageID": …}}.
-- Only the error code is kept (and only when it looks like one); the message can repeat the number.
create function collect_sms_results() returns int
language plpgsql security definer set search_path = public as $$
declare
  q record;
  resp record;
  code text;
  handled int := 0;
begin
  for q in select n.id, n.sms_request as req, n.claimed_at
             from notifications n where n.status = 'sending' and n.channel = 'sms' and n.sms_request is not null loop
    select * into resp from _http_response(q.req);
    if not found or resp.status_code is null then
      if q.claimed_at < now() - interval '10 minutes' then perform _retry_sms(q.id, 'no_response'); end if;
      continue;
    end if;
    handled := handled + 1;
    if resp.status_code between 200 and 299 and resp.body ->> 'success' = 'true' then
      update notifications set status = 'sent', sent_at = now(), last_error = null where id = q.id and status = 'sending';
      continue;
    end if;
    code := resp.body ->> 'errorCode';
    perform _retry_sms(q.id, case when code ~ '^[A-Za-z]{1,8}-?[0-9]{1,6}$' then 'unifonic:' || code
                                  else 'http_' || resp.status_code end);
  end loop;
  return handled;
end $$;

-- 0028's every-minute job, now also collecting the SMS replies. Where pg_cron is missing (the tests) this does nothing.
do $outer$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(j.jobname) from cron.job j where j.jobname = 'notify-dispatch';
    perform cron.schedule('notify-dispatch', '* * * * *',
      'select public.dispatch_notifications(); select public.collect_push_results(); select public.collect_sms_results();');
  end if;
end
$outer$;

revoke all on function _secret(text) from public, anon, authenticated;
revoke all on function _secret_since(text) from public, anon, authenticated;
revoke all on function _sms_post(text, text) from public, anon, authenticated;
revoke all on function dispatch_notifications(int) from public, anon, authenticated;
revoke all on function _retry_sms(uuid, text) from public, anon, authenticated;
revoke all on function collect_sms_results() from public, anon, authenticated;
