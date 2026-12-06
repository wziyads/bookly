-- Plan 53: close signed-in-only functions to visitors.
-- Each function below already raises for a visitor (it checks auth.uid() or calls a guard: _venue_for_owner,
-- _guard_business, is_admin). Earlier migrations granted EXECUTE to anon as well; revoking it makes a visitor
-- get "permission denied" before the function runs, so a mistake inside one cannot expose anything to visitors.
-- Kept open to anon: browsing (search, slots, reviews), the helpers that row-level-security and storage
-- policies call, and unregister_push_token: a session that expired before sign-out must still let the device
-- remove its own token (0027), so a visitor may call it; it deletes only the row holding that exact token.
-- authenticated keeps every grant it has today.

revoke execute on function admin_businesses(business_status) from anon;
revoke execute on function admin_reviews(boolean,integer,integer) from anon;
revoke execute on function admin_save_category(text,text,text) from anon;
revoke execute on function admin_save_city(uuid,text,text,text,double precision,double precision,jsonb) from anon;
revoke execute on function admin_set_business_status(uuid,business_status,text,text,text,text) from anon;
revoke execute on function admin_set_period(uuid,date,date) from anon;
revoke execute on function admin_set_review_hidden(uuid,boolean) from anon;
revoke execute on function create_booking(uuid,timestamp with time zone,uuid,text,text,gender,text,boolean,double precision,double precision,text,uuid) from anon;
revoke execute on function create_group_booking(uuid,timestamp with time zone,text,jsonb,text) from anon;
revoke execute on function create_venue_booking(uuid,date,uuid,uuid[],integer,jsonb,uuid,text,numeric) from anon;
revoke execute on function delete_my_account() from anon;
revoke execute on function my_bookings(boolean,integer,integer) from anon;
revoke execute on function my_venue_bookings(boolean,integer,integer) from anon;
revoke execute on function my_packages() from anon;
revoke execute on function my_pet_records(uuid) from anon;
revoke execute on function save_pet_record(uuid,text,text,date,date,text,uuid) from anon;
revoke execute on function delete_pet_record(uuid) from anon;
revoke execute on function my_reviewable_bookings() from anon;
revoke execute on function submit_review(uuid,integer,text) from anon;
revoke execute on function register_push_token(text,text) from anon;
revoke execute on function set_my_photo_visible(uuid,boolean) from anon;
revoke execute on function my_staff_invites() from anon;
revoke execute on function answer_staff_invite(uuid,boolean) from anon;
revoke execute on function leave_staff(uuid) from anon;
revoke execute on function my_businesses() from anon;
revoke execute on function resubmit_business(uuid) from anon;
revoke execute on function business_bookings(uuid,timestamp with time zone,timestamp with time zone,uuid,boolean) from anon;
revoke execute on function business_venue_bookings(uuid,timestamp with time zone,timestamp with time zone,boolean) from anon;
revoke execute on function business_clients(uuid,text,integer,integer) from anon;
revoke execute on function business_packages(uuid,text) from anon;
revoke execute on function client_history(uuid,text) from anon;
revoke execute on function client_venue_history(uuid,text) from anon;
revoke execute on function clinic_pet_records(uuid,uuid) from anon;
revoke execute on function save_clinic_record(uuid,uuid,text,text,date,date,text,uuid) from anon;
revoke execute on function close_package(uuid) from anon;
revoke execute on function save_package(uuid,text,text,uuid,integer,date,text) from anon;
revoke execute on function create_walk_in(uuid,uuid,timestamp with time zone,text,text,text) from anon;
revoke execute on function set_booking_status(uuid,booking_status) from anon;
revoke execute on function set_venue_booking_status(uuid,booking_status) from anon;
revoke execute on function set_client_note(uuid,text,text) from anon;
revoke execute on function set_service_staff(uuid,uuid[]) from anon;
revoke execute on function set_staff_services(uuid,uuid[]) from anon;
revoke execute on function set_staff_shifts(uuid,schedule_kind,jsonb) from anon;
revoke execute on function owner_reviews(uuid,integer,integer) from anon;
revoke execute on function reply_to_review(uuid,text) from anon;
revoke execute on function publish_venue_terms(uuid,text) from anon;
revoke execute on function save_venue_addon(uuid,text,text,numeric,boolean,boolean,uuid) from anon;
revoke execute on function save_venue_override(uuid,date,date,uuid,uuid,boolean,numeric,text,uuid) from anon;
revoke execute on function delete_venue_override(uuid) from anon;
revoke execute on function save_venue_prices(uuid,uuid,numeric,numeric) from anon;
revoke execute on function save_venue_section(uuid,integer) from anon;
revoke execute on function save_venue_session(uuid,text,text,time without time zone,time without time zone,boolean,uuid) from anon;
revoke execute on function set_site_visits(uuid,boolean,integer,uuid[]) from anon;
