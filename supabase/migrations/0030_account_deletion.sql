-- Account deletion (Plan 6; App Store and PDPL). The person's data goes; businesses keep anonymous records of past
-- appointments. One transaction: if any step fails, nothing is deleted.
create function delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_phone text;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  -- A business cannot be left without an owner: closing or handing it over comes first.
  if exists (select 1 from businesses where owner_id = v_uid) then raise exception 'APP:owns_business'; end if;
  select phone into v_phone from profiles where id = v_uid;

  -- Upcoming bookings are cancelled as by the customer (the business is told by the notification trigger).
  update bookings set status = 'cancelled_by_customer', cancelled_at = now()
   where booked_by = v_uid and status in ('confirmed', 'pending_payment') and starts_at > now();
  -- The business keeps that an appointment happened, not who it was for.
  update bookings set person_name = 'عميل محذوف', person_phone = null where booked_by = v_uid and for_self;
  -- Bookings made for a guest keep the guest's details (the guest's data and the business's record).
  update bookings set booked_by = null where booked_by = v_uid;
  -- Businesses' private notes about this person.
  if v_phone is not null then delete from client_notes where phone = v_phone; end if;
  -- A linked staff entry stays with the business, unlinked; showing the photo was this person's consent.
  update staff set profile_id = null, show_photo = false where profile_id = v_uid;
  -- The sign-in account; the profile, device tokens and the person's notifications go with it.
  delete from auth.users where id = v_uid;
end $$;

revoke all on function delete_my_account() from public, anon, authenticated;
grant execute on function delete_my_account() to anon, authenticated;
