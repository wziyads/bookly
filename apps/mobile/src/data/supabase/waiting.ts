/**
 * Whether the live database has 0069 (waiting for a full day). While false, the live backend never calls day_is_full, wait_for_day,
 * stop_waiting or my_waiting, says so in `capabilities.waiting`, and the app looks as before: no button under "no times", no waiting
 * days in My bookings. True since 0069 went live (2026-12-11, owner's yes).
 */
export const WAITING_LIVE = true;
