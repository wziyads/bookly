-- Account deletion (Plan 6; App Store and PDPL). The person's data goes; businesses keep anonymous records of past
-- appointments. One transaction: if any step fails, nothing is deleted.

-- Photo files whose rows are gone; a service-role job removes them from Storage (Supabase may refuse deleting
-- Storage files from SQL). Server-only.
create table storage_cleanup (
  path text primary key,
  queued_at timestamptz not null default now()
);
revoke all on storage_cleanup from anon, authenticated;
alter table storage_cleanup enable row level security;

create function delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_phone text;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  -- A listed business, or one with any booking, cannot be left without an owner: the team closes or hands it over.
  -- A registration still waiting or rejected, never booked, goes with the account.
  if exists (select 1 from businesses b
              where b.owner_id = v_uid
                and (b.status not in ('pending', 'rejected') or exists (select 1 from bookings k where k.business_id = b.id))) then
    raise exception 'APP:owns_business';
  end if;
  select phone into v_phone from profiles where id = v_uid;

  -- Upcoming bookings they made are cancelled as by the customer (the business is told by the notification trigger).
  update bookings set status = 'cancelled_by_customer', cancelled_at = now()
   where booked_by = v_uid and status in ('confirmed', 'pending_payment') and starts_at > now();
  -- The business keeps that an appointment happened, not who it was for: their own bookings, and past bookings that
  -- carry their number whoever made them (a walk-in, a relative). Upcoming bookings others made for them stand.
  update bookings set person_name = 'عميل محذوف', person_phone = null, notes = ''
   where (booked_by = v_uid and for_self)
      or (v_phone is not null and person_phone = v_phone and starts_at <= now());
  -- Bookings made for a guest keep the guest's details (the guest's data and the business's record).
  update bookings set booked_by = null where booked_by = v_uid;
  -- Businesses' private notes about this person.
  if v_phone is not null then delete from client_notes where phone = v_phone; end if;

  -- A linked staff entry stays with the business, unlinked, without their photo or number; invitations to their
  -- number lose it too.
  insert into storage_cleanup (path)
  select s.photo_path from staff s where s.profile_id = v_uid and s.photo_path is not null
  on conflict (path) do nothing;
  update staff set profile_id = null, show_photo = false, photo_path = null, phone = null where profile_id = v_uid;
  if v_phone is not null then update staff set phone = null where phone = v_phone; end if;

  -- Their unbooked registrations (checked above) and everything under them; photo files are queued for removal.
  insert into storage_cleanup (path)
  select p.path from business_photos p join businesses b on b.id = p.business_id where b.owner_id = v_uid
  union
  select s.photo_path from staff s join businesses b on b.id = s.business_id where b.owner_id = v_uid and s.photo_path is not null
  on conflict (path) do nothing;
  delete from businesses where owner_id = v_uid;

  -- The sign-in account; the profile, device tokens and the person's notifications go with it.
  delete from auth.users where id = v_uid;
end $$;

revoke all on function delete_my_account() from public, anon, authenticated;
grant execute on function delete_my_account() to anon, authenticated;
