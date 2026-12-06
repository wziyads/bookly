import { PixelRatio } from 'react-native';

import { addDays, addMonths, dayChips, dualDate, formatTime, formatWallTime, relativeDayKey, riyadhDay, riyadhWeekday } from './dates';

const now = new Date('2026-11-21T21:30:00Z'); // 00:30 on 22 Nov in Riyadh

test('tests run outside Riyadh time', () => {
  expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('America/New_York');
});
test('riyadhDay', () => {
  expect(riyadhDay(now)).toBe('2026-11-22');
  expect(riyadhDay(new Date('2026-11-21T20:59:59Z'))).toBe('2026-11-21');
  expect(riyadhDay(new Date('2026-11-21T21:00:00Z'))).toBe('2026-11-22');
});
test('dayChips', () => {
  expect(dayChips(now, 60)).toHaveLength(14);
  expect(dayChips(now, 2)).toEqual(['2026-11-22', '2026-11-23', '2026-11-24']);
  expect(dayChips(now, 0)).toEqual(['2026-11-22']);
  expect(dayChips(now, 13)).toHaveLength(14);
});
test('addDays', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
});
test("addMonths: calendar months, a day past the month's end becomes its last day (Review Focus 4)", () => {
  expect(addMonths('2026-11-22', 1)).toBe('2026-12-22');
  expect(addMonths('2026-11-22', 3)).toBe('2027-02-22');
  expect(addMonths('2026-11-22', 6)).toBe('2027-05-22');
  expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
  expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
  expect(addMonths('2026-08-31', 6)).toBe('2027-02-28');
  expect(addMonths('2026-10-31', 1)).toBe('2026-11-30');
  expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
  expect(addMonths('2026-12-31', 3)).toBe('2027-03-31');
});
test('formatTime', () => {
  expect(formatTime('2026-11-22T14:30:00Z', 'en')).toBe('5:30 PM');
  expect(formatTime('2026-11-22T14:30:00Z', 'ar')).toBe('٥:٣٠ م');
  expect(formatTime('2026-11-22T06:05:00+03:00', 'ar')).toBe('٦:٠٥ ص');
  expect(formatTime('2026-11-22T00:00:00+03:00', 'en')).toBe('12:00 AM');
  expect(formatTime('2026-11-22T12:00:00+03:00', 'en')).toBe('12:00 PM');
});
test('dualDate', () => {
  // Where it may break is below.
  const plain = (...args: Parameters<typeof dualDate>) => dualDate(...args).replace(/\u00a0/g, ' ');
  expect(plain('2026-11-22', 'en', false)).toBe('22 November 2026 · 12 Jumada al-Akhirah 1448 AH');
  expect(plain('2026-05-02', 'en', true)).toBe('15 Dhu al-Qadah 1447 AH · 2 May 2026');
  expect(plain('2026-11-22', 'ar', true)).toBe('١٢ جمادى الآخرة ١٤٤٨ هـ، ٢٢ نوفمبر ٢٠٢٦');
});
test('relativeDayKey', () => {
  expect(relativeDayKey('2026-11-22', now)).toBe('today');
  expect(relativeDayKey('2026-11-23', now)).toBe('tomorrow');
  expect(relativeDayKey('2026-11-21', now)).toBeNull();
  expect(relativeDayKey('2026-11-24', now)).toBeNull();
});
test('riyadhWeekday is the Riyadh weekday, 0 = Sunday', () => {
  expect(riyadhWeekday(new Date('2026-11-22T06:00:00Z'))).toBe(0); // Sunday
  expect(riyadhWeekday(new Date('2026-11-21T20:59:59Z'))).toBe(6); // Saturday 23:59 in Riyadh
  expect(riyadhWeekday(new Date('2026-11-21T21:00:00Z'))).toBe(0);
  // 02:00 Sunday in Riyadh is still Saturday evening in New York
  const instant = new Date('2026-11-21T23:00:00Z');
  expect(instant.getDay()).toBe(6);
  expect(riyadhWeekday(instant)).toBe(0);
});
test('formatWallTime formats an HH:MM wall-clock time', () => {
  expect(formatWallTime('09:00', 'en')).toBe('9:00 AM');
  expect(formatWallTime('23:30', 'en')).toBe('11:30 PM');
  expect(formatWallTime('00:00', 'en')).toBe('12:00 AM');
  expect(formatWallTime('12:05', 'en')).toBe('12:05 PM');
  expect(formatWallTime('16:00', 'ar')).toBe('٤:٠٠ م');
  expect(formatWallTime('01:00', 'ar')).toBe('١:٠٠ ص');
});

describe('where a date may break', () => {
  // ~ stands for a space that does not break.
  const shown = (day: string, lang: 'ar' | 'en', hijriFirst: boolean) => dualDate(day, lang, hijriFirst).replace(/\u00a0/g, '~');
  const scale = jest.spyOn(PixelRatio, 'getFontScale');
  afterAll(() => scale.mockRestore());

  test('the Gregorian date stays whole, the Hijri day keeps its month and the year its «هـ»', () => {
    scale.mockReturnValue(1);
    expect(shown('2026-11-22', 'en', true)).toBe('12~Jumada al-Akhirah 1448~AH · 22~November~2026');
    expect(shown('2026-11-22', 'en', false)).toBe('22~November~2026 · 12~Jumada al-Akhirah 1448~AH');
    expect(shown('2026-11-22', 'ar', true)).toBe('١٢~جمادى الآخرة ١٤٤٨~هـ، ٢٢~نوفمبر~٢٠٢٦');
  });

  test('in large text a whole date can be wider than the screen, so it breaks anywhere, as before', () => {
    scale.mockReturnValue(1.6);
    expect(shown('2026-11-22', 'en', true)).toBe('12 Jumada al-Akhirah 1448 AH · 22 November 2026');
  });
});
