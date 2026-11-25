-- Plan 26: a resubmitted business keeps its earlier rejection reason, and the server checks the Arabic name.
--
-- resubmit_business and _guard_business are copied from 0049 with three changes: resubmit_business no longer clears
-- status_note; the guard's resubmit branch requires the note unchanged (so a direct update of the note stays forbidden);
-- the guard checks name_ar on insert or change for every writer (whitespace-trimmed, empty -> name_required, over 80 -> too_long).
-- admin_set_business_status (0026) already sets the note to '' on approval and replaces it on a rejection or suspension:
-- unchanged. resubmit_business is a plain function replace (grants persist, re-applied below as in 0049).

create or replace function _guard_business() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- The Arabic business name: required, at most 80 characters, stored trimmed of all whitespace incl. tab, newline, U+00A0 and U+3000 (every writer, admins included).
  if tg_op = 'INSERT' or new.name_ar is distinct from old.name_ar then
    new.name_ar := regexp_replace(coalesce(new.name_ar, ''), E'^[\\s\u00A0\u3000]+|[\\s\u00A0\u3000]+$', '', 'g');
    if new.name_ar = '' then raise exception 'APP:name_required'; end if;
    if char_length(new.name_ar) > 80 then raise exception 'APP:too_long'; end if;
  end if;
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
     and new.status_note is not distinct from old.status_note
     and new.owner_id is not distinct from old.owner_id
     and new.serves is not distinct from old.serves then
    null; -- the owner's resubmission, from resubmit_business: only the status and its time change hands; the earlier reason stays for the admin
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

create or replace function resubmit_business(p_business_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  perform 1 from businesses where id = p_business_id for update;
  if (select status from businesses where id = p_business_id) <> 'rejected' then raise exception 'APP:invalid'; end if;
  perform set_config('app.resubmit', p_business_id::text, true);
  update businesses set status = 'pending', status_changed_at = now() where id = p_business_id;
  perform set_config('app.resubmit', '', true);
end $$;

revoke all on function resubmit_business(uuid) from public, anon, authenticated;
grant execute on function resubmit_business(uuid) to anon, authenticated;
