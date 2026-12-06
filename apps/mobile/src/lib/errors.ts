export const APP_ERROR_CODES = ['auth_required','booking_limit','forbidden','gender_required','gender_section',
  'gender_staff','invalid','invalid_phone','invalid_transition','name_required','no_room','not_found',
  'not_on_shift','off_grid','person_busy','prayer','staff_busy','staff_cannot','time_off','too_early',
  'too_far','too_late','too_long','too_soon','unavailable','bad_code','rate_limited','network','unknown',
  'bad_cr','in_use','photo_consent','shift_overlap','too_many_photos','note_required','period_overlap','duplicate','owns_business','not_reviewable','already_reviewed',
  'home_unavailable','no_location','address_required','out_of_area','group_unavailable',
  'invalid_licence','pet_required','not_your_pet','too_many_pets','no_visit','too_many_records',
  'over_capacity','section_busy','terms_required','terms_changed','price_changed','closed','addon_unavailable','body_required','overlap',
  'too_many','not_supported','visit_limit','staff_required','venue_busy','details_changed','bad_words','too_many_reports','reply_locked','too_many_waiting','times_open','not_full'] as const;
export type AppErrorCode = typeof APP_ERROR_CODES[number];

export class AppError extends Error {
  constructor(public code: AppErrorCode) {
    super(`APP:${code}`);
    this.name = 'AppError';
  }
}

const isCode = (s: string): s is AppErrorCode => (APP_ERROR_CODES as readonly string[]).includes(s);

/** Turns anything thrown into an AppError. Raw server text never reaches the user. */
export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  const message = typeof e === 'object' && e !== null && 'message' in e ? String((e as { message: unknown }).message) : '';
  const m = /APP:([a-z_]+)/.exec(message);
  if (m) return new AppError(isCode(m[1]) ? m[1] : 'unknown');
  if (/network request failed|network request timed out|failed to fetch|fetch failed|load failed/i.test(message)) return new AppError('network');
  return new AppError('unknown');
}

const SLOT_GONE: readonly AppErrorCode[] = ['staff_busy', 'no_room', 'not_on_shift', 'time_off', 'too_soon', 'unavailable', 'prayer', 'venue_busy'];
/** The chosen time can no longer be booked; the screen should send the customer back to pick another. */
export const isSlotGone = (code: AppErrorCode): boolean => SLOT_GONE.includes(code);
