/**
 * Whether the live database has 0069 (waiting for a full day). While false, the live backend never calls day_is_full, wait_for_day,
 * stop_waiting or my_waiting, says so in `capabilities.waiting`, and the app looks as before: no button under "no times", no waiting
 * days in My bookings. Set it to true in the commit that follows the live push of 0069 (which comes after 0068).
 */
export const WAITING_LIVE = false;
