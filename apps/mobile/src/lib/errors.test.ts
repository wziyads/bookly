import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';

import { APP_ERROR_CODES, AppError, isSlotGone, toAppError } from './errors';

test('finds the code in the message', () => {
  expect(toAppError(new Error('APP:staff_busy')).code).toBe('staff_busy');
  expect(toAppError({ message: 'P0001: APP:prayer', code: 'P0001' }).code).toBe('prayer');
});
test('network failures', () => {
  for (const m of ['Network request failed', 'Network request timed out', 'Failed to fetch', 'fetch failed', 'Load failed']) {
    expect(toAppError(new TypeError(m)).code).toBe('network');
  }
});
test('a PostgREST-style timeout message is a network failure', () => {
  expect(toAppError({ message: 'TypeError: Network request timed out' }).code).toBe('network');
});
test('a plain TypeError is not a network failure', () => {
  expect(toAppError(new TypeError('x is not a function')).code).toBe('unknown');
});
test('unknown codes and odd values', () => {
  expect(toAppError(new Error('APP:not_a_code')).code).toBe('unknown');
  expect(toAppError(null).code).toBe('unknown');
  expect(toAppError('boom').code).toBe('unknown');
  expect(toAppError(new Error('something else')).code).toBe('unknown');
});
test('an AppError passes through', () => {
  const e = new AppError('forbidden');
  expect(toAppError(e)).toBe(e);
});
test('every code has an Arabic and an English message', () => {
  for (const c of APP_ERROR_CODES) {
    expect(ar.errors[c]).toBeTruthy();
    expect(en.errors[c]).toBeTruthy();
  }
});
test('no message names the product', () => {
  for (const c of APP_ERROR_CODES) expect(`${ar.errors[c]}${en.errors[c]}`).not.toMatch(/bookly/i);
});
test('isSlotGone', () => {
  for (const c of ['staff_busy', 'no_room', 'not_on_shift', 'time_off', 'too_soon', 'unavailable', 'prayer', 'venue_busy'] as const)
    expect(isSlotGone(c)).toBe(true);
  expect(isSlotGone('network')).toBe(false);
  expect(isSlotGone('booking_limit')).toBe(false);
});
test('fetch failure wordings are network', () => {
  expect(toAppError({ message: 'TypeError: Network request failed' }).code).toBe('network');
  expect(toAppError({ message: 'TypeError: Failed to fetch' }).code).toBe('network');
  expect(toAppError({ message: 'TypeError: fetch failed' }).code).toBe('network');
});
test('the pet clinic codes are known (Plan 13)', () => {
  for (const c of ['invalid_licence', 'pet_required', 'not_your_pet', 'too_many_pets']) {
    expect(toAppError(new Error(`APP:${c}`)).code).toBe(c);
  }
});
test('the pet record codes are known (Plan 14)', () => {
  expect(toAppError(new Error('APP:no_visit')).code).toBe('no_visit');
  expect(toAppError(new Error('APP:too_many_records')).code).toBe('too_many_records');
});
test('the venue codes are known (Plan 17)', () => {
  for (const c of ['over_capacity', 'section_busy', 'terms_required', 'terms_changed', 'price_changed', 'closed', 'addon_unavailable',
    'body_required', 'overlap', 'too_many']) {
    expect(toAppError(new Error(`APP:${c}`)).code).toBe(c);
    expect((APP_ERROR_CODES as readonly string[]).includes(c)).toBe(true);
  }
});
test('venue_busy is known and says the venue is booked or closed (Plan 23)', () => {
  expect(toAppError(new Error('APP:venue_busy')).code).toBe('venue_busy');
  expect(ar.errors.venue_busy).toBe('المكان محجوز أو مغلق في هذا الوقت. اختر وقتًا آخر.');
  expect(en.errors.venue_busy).toBe('The venue is booked or closed at this time. Choose another time.');
});
test('details_changed is known (Plan 28: approval of details the owner changed meanwhile)', () => {
  expect(toAppError({ message: 'APP:details_changed', code: 'P0001' }).code).toBe('details_changed');
});
