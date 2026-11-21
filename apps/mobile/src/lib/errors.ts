export const APP_ERROR_CODES = ['auth_required','booking_limit','forbidden','gender_required','gender_section',
  'gender_staff','invalid','invalid_phone','invalid_transition','name_required','no_room','not_found',
  'not_on_shift','off_grid','person_busy','prayer','staff_busy','staff_cannot','time_off','too_early',
  'too_far','too_late','too_long','too_soon','unavailable','bad_code','rate_limited','network','unknown'] as const;
export type AppErrorCode = typeof APP_ERROR_CODES[number];
