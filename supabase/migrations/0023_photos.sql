-- Plan 3, Task 13: business photos and staff photos in a private Storage bucket.
-- Paths: business/<business_id>/<file> and staff/<staff_id>/<file>. Customers read a staff photo only while it is
-- that staff member's public photo (the same rule as staff_public: their consent, not hidden by the business).

create table business_photos (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  path text not null unique,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index business_photos_business_idx on business_photos (business_id, sort_order);
alter table business_photos enable row level security;
create policy business_photos_read on business_photos for select using (is_business_visible(business_id));
create policy business_photos_insert on business_photos for insert
  with check (is_business_owner(business_id) and path like 'business/' || business_id::text || '/%');
create policy business_photos_delete on business_photos for delete using (is_business_owner(business_id));
grant select on business_photos to anon, authenticated;
grant insert, delete on business_photos to authenticated;

create function _limit_business_photos() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from businesses where id = new.business_id for update; -- one insert at a time per business
  if (select count(*) from business_photos where business_id = new.business_id) >= 6 then
    raise exception 'APP:too_many_photos';
  end if;
  return new;
end $$;
create trigger limit_business_photos before insert on business_photos
  for each row execute function _limit_business_photos();

create function _check_staff_photo_path() returns trigger
language plpgsql set search_path = public as $$
begin
  -- checked only when the path is set or changed, so older rows can still be edited
  if (tg_op = 'INSERT' or new.photo_path is distinct from old.photo_path)
     and new.photo_path is not null and new.photo_path not like 'staff/' || new.id::text || '/%' then
    raise exception 'APP:invalid';
  end if;
  return new;
end $$;
create trigger check_staff_photo_path before insert or update on staff
  for each row execute function _check_staff_photo_path();

-- The id in a photo path, or null when the path is not <kind>/<uuid>/<file>.
create function _photo_path_id(p_path text, p_kind text) returns uuid
language plpgsql immutable set search_path = public as $$
begin
  if array_length(string_to_array(p_path, '/'), 1) <> 3 or split_part(p_path, '/', 1) <> p_kind
     or split_part(p_path, '/', 3) = '' then
    return null;
  end if;
  return split_part(p_path, '/', 2)::uuid;
exception when invalid_text_representation then
  return null;
end $$;

-- Called from storage policies with the caller's role, so these two are granted to clients (like is_business_owner).
create function photo_readable(p_path text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_business uuid := _photo_path_id(p_path, 'business');
  v_staff uuid := _photo_path_id(p_path, 'staff');
begin
  if v_business is not null then return coalesce(is_business_visible(v_business), false); end if;
  if v_staff is not null then
    return exists (select 1 from staff_public sp where sp.photo_path = p_path)
        or coalesce(is_business_owner(staff_business_id(v_staff)), false)
        or exists (select 1 from staff s where s.id = v_staff and s.profile_id = auth.uid());
  end if;
  return false;
end $$;

create function photo_writable(p_path text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_business uuid := _photo_path_id(p_path, 'business');
  v_staff uuid := _photo_path_id(p_path, 'staff');
begin
  if auth.uid() is null then return false; end if;
  if v_business is not null then return coalesce(is_business_owner(v_business), false); end if;
  if v_staff is not null then return coalesce(is_business_owner(staff_business_id(v_staff)), false); end if;
  return false;
end $$;

insert into storage.buckets (id, name, public) values ('photos', 'photos', false) on conflict (id) do nothing;

create policy photos_read on storage.objects for select
  using (bucket_id = 'photos' and photo_readable(name));
create policy photos_insert on storage.objects for insert
  with check (bucket_id = 'photos' and photo_writable(name));
create policy photos_update on storage.objects for update
  using (bucket_id = 'photos' and photo_writable(name)) with check (bucket_id = 'photos' and photo_writable(name));
create policy photos_delete on storage.objects for delete
  using (bucket_id = 'photos' and photo_writable(name));

revoke all on function _limit_business_photos() from public, anon, authenticated;
revoke all on function _check_staff_photo_path() from public, anon, authenticated;
revoke all on function _photo_path_id(text, text) from public, anon, authenticated;
revoke all on function photo_readable(text) from public, anon, authenticated;
revoke all on function photo_writable(text) from public, anon, authenticated;
grant execute on function photo_readable(text) to anon, authenticated;
grant execute on function photo_writable(text) to anon, authenticated;
