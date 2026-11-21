import { weeklyHours } from './hours';

test('merges overlaps and sorts', () => {
  expect(weeklyHours([{ weekday: 0, start: '16:00', end: '01:00' }, { weekday: 0, start: '09:00', end: '12:30' },
                      { weekday: 0, start: '12:00', end: '14:00' }]))
    .toMatchObject({ 0: [{ start: '09:00', end: '14:00' }, { start: '16:00', end: '01:00' }] });
});
test('keeps days apart, every day present, touching ranges merge', () => {
  const r = weeklyHours([{ weekday: 2, start: '09:00', end: '12:00' }, { weekday: 2, start: '12:00', end: '15:00' },
                         { weekday: 3, start: '10:00', end: '11:00' }]);
  expect(r[2]).toEqual([{ start: '09:00', end: '15:00' }]);
  expect(r[3]).toEqual([{ start: '10:00', end: '11:00' }]);
  expect(r[0]).toEqual([]);
  expect(Object.keys(r)).toHaveLength(7);
});
test('a shift past midnight absorbs later overlapping shifts that day', () => {
  expect(weeklyHours([{ weekday: 1, start: '20:00', end: '02:00' }, { weekday: 1, start: '22:00', end: '23:00' }])[1])
    .toEqual([{ start: '20:00', end: '02:00' }]);
});
test('accepts HH:MM:SS from the database', () => {
  expect(weeklyHours([{ weekday: 4, start: '09:00:00', end: '17:00:00' }])[4]).toEqual([{ start: '09:00', end: '17:00' }]);
});
