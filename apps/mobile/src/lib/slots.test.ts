import { groupSlots } from './slots';

const at = (h: string) => ({ start: `2026-11-22T${h}:00+03:00`, end: `2026-11-22T${h}:00+03:00`, staffIds: [] });

test('groups by Riyadh hour', () => {
  expect(groupSlots([at('00:30'), at('09:00'), at('12:00'), at('16:30'), at('17:00')]).map(g => [g.part, g.slots.length]))
    .toEqual([['night', 1], ['morning', 1], ['afternoon', 2], ['evening', 1]]);
});
test('boundaries: 03 is night, 04 is morning, 11 morning, 23 evening', () => {
  const g = groupSlots([at('03:59'), at('04:00'), at('11:59'), at('23:30')]);
  expect(g.map(x => [x.part, x.slots.length])).toEqual([['night', 1], ['morning', 2], ['evening', 1]]);
});
test('uses Riyadh time, not the UTC hour', () => {
  // 21:30Z is 00:30 in Riyadh: night
  const s = { start: '2026-11-21T21:30:00Z', end: '2026-11-21T22:00:00Z', staffIds: [] };
  expect(groupSlots([s]).map(x => x.part)).toEqual(['night']);
});
test('empty input and order', () => {
  expect(groupSlots([])).toEqual([]);
  expect(groupSlots([at('18:00'), at('05:00')]).map(x => x.part)).toEqual(['morning', 'evening']);
});
