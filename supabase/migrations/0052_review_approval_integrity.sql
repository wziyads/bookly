-- Plan 28: approval pins the details the admin reviewed; no reviews of a business that is not approved.
--
-- 1. admin_set_business_status (0026) gains p_name_ar, p_cr_number, p_vet_licence (default null = not sent): the Arabic
--    name, CR and vet licence the admin's detail screen showed. On approval only, the row is read for update and a sent
--    value that no longer matches the stored one is refused with APP:details_changed (vet_licence compared as
--    coalesce(vet_licence, ''), so '' means "no licence shown"). A rejection or suspension ignores them. Old builds send
--    none (the named three-argument call still resolves) and keep today's behaviour. The row lock serialises with an
--    owner's edit in flight: it lands first (and is caught) or waits until after the approval (and the guard's identity
--    lock then refuses it). Otherwise copied from 0026. The signature changes, so the three-argument function is dropped
--    (nothing else depends on it) and the grants are re-applied as 0026 did.
-- 2. submit_review (0046) and my_reviewable_bookings (0043), each with only one change: the booking's business must be
--    approved (else not_reviewable / not listed). A reinstated business is reviewable again inside the 30-day window.

drop function admin_set_business_status(uuid, business_status, text);

create function admin_set_business_status(p_business_id uuid, p_status business_status, p_note text default '',
                                          p_name_ar text default null, p_cr_number text default null,
                                          p_vet_licence text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  b businesses%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  -- Locked: an owner's edit in flight lands before the comparison below, or waits until after the decision.
  select * into b from businesses where id = p_business_id for update;
  if not found then raise exception 'APP:not_found'; end if;
  if p_status = 'pending' then raise exception 'APP:invalid'; end if;
  if p_status = b.status then raise exception 'APP:invalid_transition'; end if;
  if p_status in ('rejected', 'suspended') then
    if v_note = '' then raise exception 'APP:note_required'; end if;
    if char_length(v_note) > 300 then raise exception 'APP:too_long'; end if;
  else
    v_note := '';
    -- Approval is of the version the admin saw: each value sent must still be the stored one.
    if (p_name_ar is not null and b.name_ar <> p_name_ar)
       or (p_cr_number is not null and b.cr_number <> p_cr_number)
       or (p_vet_licence is not null and coalesce(b.vet_licence, '') <> p_vet_licence) then
      raise exception 'APP:details_changed';
    end if;
  end if;
  update businesses set status = p_status, status_note = v_note, status_changed_at = now() where id = p_business_id;
end $$;

create or replace function submit_review(p_booking_id uuid, p_rating int, p_body text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare
  k bookings%rowtype;
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'APP:invalid'; end if;
  if char_length(v_body) > 500 then raise exception 'APP:too_long'; end if;
  select * into k from bookings
   where id = p_booking_id and booked_by = auth.uid() and status = 'completed' and ends_at >= now() - interval '30 days'
     and not exists (select 1 from services s where s.id = bookings.service_id and s.kind = 'site_visit')
     and exists (select 1 from businesses b where b.id = bookings.business_id and b.status = 'approved');
  if not found then raise exception 'APP:not_reviewable'; end if;
  -- No reviews of one's own business (owner or linked staff).
  if coalesce(is_business_owner(k.business_id), false) or coalesce(is_business_staff(k.business_id), false) then
    raise exception 'APP:not_reviewable';
  end if;
  -- A group is one booking: one review, on any of its people's rows (the group row lock holds that for two calls at once).
  if k.group_id is not null then perform 1 from booking_groups where id = k.group_id for update; end if;
  if exists (select 1 from reviews r join bookings g on g.id = r.booking_id
              where g.id = k.id or g.group_id = k.group_id) then raise exception 'APP:already_reviewed'; end if;
  begin
    insert into reviews (booking_id, business_id, author_id, rating, body)
    values (k.id, k.business_id, auth.uid(), p_rating, v_body) returning id into v_id;
  exception when unique_violation then
    -- Two calls at once for one booking: the second one lost the race to the unique key.
    raise exception 'APP:already_reviewed';
  end;
  return v_id;
end $$;

create or replace function my_reviewable_bookings() returns setof uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  return query
  select k.id from bookings k
   where k.booked_by = auth.uid() and k.status = 'completed' and k.ends_at >= now() - interval '30 days'
     and not exists (select 1 from services s where s.id = k.service_id and s.kind = 'site_visit')
     and exists (select 1 from businesses b where b.id = k.business_id and b.status = 'approved')
     and not exists (select 1 from reviews r join bookings g on g.id = r.booking_id
                      where g.id = k.id or g.group_id = k.group_id)
     -- a group once: the row of its first person who can still be reviewed
     and not exists (select 1 from bookings g
                      where g.group_id = k.group_id and g.booked_by = k.booked_by and g.status = 'completed'
                        and g.ends_at >= now() - interval '30 days' and (g.starts_at, g.id) < (k.starts_at, k.id))
     and not coalesce(is_business_owner(k.business_id), false) and not coalesce(is_business_staff(k.business_id), false);
end $$;

-- ---------------------------------------------------------------- privileges
-- Client functions: anon may execute only to receive APP:auth_required (each checks auth.uid() first).
-- admin_set_business_status was dropped and recreated: its grants are re-applied as 0026 did. submit_review and
-- my_reviewable_bookings were replaced in place and keep theirs; stated again.
revoke all on function admin_set_business_status(uuid, business_status, text, text, text, text) from public, anon, authenticated;
grant execute on function admin_set_business_status(uuid, business_status, text, text, text, text) to anon, authenticated;
revoke all on function submit_review(uuid, int, text) from public, anon, authenticated;
grant execute on function submit_review(uuid, int, text) to anon, authenticated;
revoke all on function my_reviewable_bookings() from public, anon, authenticated;
grant execute on function my_reviewable_bookings() to anon, authenticated;
