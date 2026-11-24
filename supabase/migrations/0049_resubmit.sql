-- Plan 25: a rejected business can be sent back for review by its owner, and the admin's review list names the service.
--
-- resubmit_business(p_business_id): the owner moves a rejected business to pending, clears the note and stamps
-- status_changed_at (auth_required, forbidden, invalid unless rejected). It is the only way a non-admin changes a status:
-- it sets the transaction-local app.resubmit to the business's id, which _guard_business accepts for exactly
-- rejected -> pending (note empty, owner and serves unchanged), and clears it again. A plain update stays forbidden.
-- _guard_business is copied from 0037 with the resubmit branch added and the identity lock (name_ar, cr_number, category,
-- city, vet licence) widened from approved to approved or suspended (Plan 25 ruling).
-- _notify_business_status (0027) already queues only for approved, rejected and suspended, so a change to pending sends
-- nothing and never casts to a business_pending kind: left as it is.
-- admin_reviews is its latest text (0031) with service_name_ar and service_name_en at the end (the return type changes:
-- dropped and recreated, grants re-applied).

create or replace function _guard_business() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.cr_number is distinct from old.cr_number then
    new.cr_number := regexp_replace(translate(coalesce(new.cr_number, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '\s', '', 'g');
    if new.cr_number !~ '^[0-9]{10}$' then raise exception 'APP:bad_cr'; end if;
  end if;
  if tg_op = 'INSERT' or new.phone is distinct from old.phone then
    new.phone := nullif(normalize_phone(translate(new.phone, '٠١٢٣٤٥٦٧٨٩', '0123456789')), '');
    if new.phone is not null and new.phone !~ '^\+9665[0-9]{8}$' then raise exception 'APP:invalid_phone'; end if;
  end if;
  -- The veterinary licence: pet clinics only, always present (letters, digits, - and /, 3 to 30), stored plain.
  if tg_op = 'INSERT' or new.vet_licence is distinct from old.vet_licence or new.category_slug is distinct from old.category_slug then
    new.vet_licence := nullif(regexp_replace(translate(coalesce(new.vet_licence, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '\s', '', 'g'), '');
    if new.category_slug = 'pet_clinic' then
      if new.vet_licence is null or new.vet_licence !~ '^[A-Za-z0-9/-]{3,30}$' then raise exception 'APP:invalid_licence'; end if;
    elsif new.vet_licence is not null then
      raise exception 'APP:invalid';
    end if;
    -- Pet clinics serve everyone: set on sign-up (a registration for one gender cannot become one: its sections stay).
    if new.category_slug = 'pet_clinic' then new.serves := 'both'; end if;
  end if;

  if auth.uid() is null or is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.owner_id := auth.uid();
    new.status_note := '';
    new.status_changed_at := null;
  elsif old.status = 'rejected' and new.status = 'pending'
     and current_setting('app.resubmit', true) = old.id::text
     and new.status_note = ''
     and new.owner_id is not distinct from old.owner_id
     and new.serves is not distinct from old.serves then
    null; -- the owner's resubmission, from resubmit_business: only the status, its note and its time change hands
  elsif new.status is distinct from old.status
     or new.owner_id is distinct from old.owner_id
     or new.serves is distinct from old.serves
     or new.status_note is distinct from old.status_note
     or new.status_changed_at is distinct from old.status_changed_at then
    raise exception 'APP:forbidden';
  elsif old.status in ('approved', 'suspended')
     and (new.name_ar is distinct from old.name_ar
          or new.cr_number is distinct from old.cr_number
          or new.category_slug is distinct from old.category_slug
          or new.city_id is distinct from old.city_id
          or new.vet_licence is distinct from old.vet_licence) then
    raise exception 'APP:forbidden';
  end if;
  return new;
end $$;

create function resubmit_business(p_business_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  perform 1 from businesses where id = p_business_id for update;
  if (select status from businesses where id = p_business_id) <> 'rejected' then raise exception 'APP:invalid'; end if;
  perform set_config('app.resubmit', p_business_id::text, true);
  update businesses set status = 'pending', status_note = '', status_changed_at = now() where id = p_business_id;
  perform set_config('app.resubmit', '', true);
end $$;

drop function admin_reviews(boolean, int, int);
create function admin_reviews(p_hidden boolean default null, p_limit int default 50, p_offset int default 0)
returns table (review_id uuid, business_id uuid, business_name_ar text, business_name_en text, rating int, body text,
               author text, created_at timestamptz, reply text, hidden boolean, service_name_ar text, service_name_en text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  return query
  select r.id, r.business_id, b.name_ar, b.name_en, r.rating, r.body, _first_name(p.full_name),
         r.created_at, r.reply, r.hidden, s.name_ar, s.name_en
    from reviews r join businesses b on b.id = r.business_id left join profiles p on p.id = r.author_id
    left join bookings k on k.id = r.booking_id left join services s on s.id = k.service_id
   where p_hidden is null or r.hidden = p_hidden
   order by r.created_at desc, r.id
   limit least(greatest(coalesce(p_limit, 50), 1), 100) offset greatest(coalesce(p_offset, 0), 0);
end $$;

-- resubmit_business and admin_reviews are for clients (anon only to receive APP:auth_required).
revoke all on function resubmit_business(uuid) from public, anon, authenticated;
revoke all on function admin_reviews(boolean, int, int) from public, anon, authenticated;
grant execute on function resubmit_business(uuid) to anon, authenticated;
grant execute on function admin_reviews(boolean, int, int) to anon, authenticated;
