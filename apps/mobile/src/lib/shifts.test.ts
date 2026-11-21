import { isWallTime, parseTime, shiftsOverlap, wallMinutes } from './shifts';

describe('parseTime', () => {
  test.each([
    ['9:30', '09:30'], ['09:30', '09:30'], ['٠٩:٣٠', '09:30'], [' 23:59 ', '23:59'], ['0:00', '00:00'],
  ])('%s → %s', (input, out) => expect(parseTime(input)).toBe(out));
  test.each(['24:00', '9', '09:60', '', 'ab:cd', '9:5'])('%s is not a time', (input) => expect(parseTime(input)).toBeNull());
});

test('isWallTime accepts only HH:MM', () => {
  expect(isWallTime('09:30')).toBe(true);
  expect(isWallTime('9:30')).toBe(false);
  expect(isWallTime('24:00')).toBe(false);
});

test('wallMinutes counts from midnight', () => {
  expect(wallMinutes('00:00')).toBe(0);
  expect(wallMinutes('16:30')).toBe(990);
});

describe('shiftsOverlap', () => {
  test('split shifts on one day do not overlap', () => {
    expect(shiftsOverlap([{ weekday: 1, start: '09:00', end: '12:00' }, { weekday: 1, start: '16:00', end: '22:00' }])).toBe(false);
  });
  test('touching shifts do not overlap', () => {
    expect(shiftsOverlap([{ weekday: 1, start: '09:00', end: '12:00' }, { weekday: 1, start: '12:00', end: '14:00' }])).toBe(false);
  });
  test('a shift past midnight runs to 24:00 for the check', () => {
    expect(shiftsOverlap([{ weekday: 1, start: '22:00', end: '02:00' }, { weekday: 1, start: '23:00', end: '23:30' }])).toBe(true);
    expect(shiftsOverlap([{ weekday: 1, start: '22:00', end: '02:00' }, { weekday: 1, start: '01:00', end: '03:00' }])).toBe(false);
  });
  test('the same hours on different days do not overlap', () => {
    expect(shiftsOverlap([{ weekday: 1, start: '09:00', end: '12:00' }, { weekday: 2, start: '09:00', end: '12:00' }])).toBe(false);
  });
});
