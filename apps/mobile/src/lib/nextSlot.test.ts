import { nextSlotLabel } from './nextSlot';

const NOW = new Date('2026-11-22T06:00:00Z'); // Sunday 09:00 in Riyadh

test('today, tomorrow and a later weekday, in Arabic', () => {
  expect(nextSlotLabel('2026-11-22T13:00:00Z', NOW, 'ar')).toBe('اليوم ٤:٠٠ م');
  expect(nextSlotLabel('2026-11-23T07:00:00Z', NOW, 'ar')).toBe('غدًا ١٠:٠٠ ص');
  expect(nextSlotLabel('2026-11-26T06:00:00Z', NOW, 'ar')).toBe('الخميس ٩:٠٠ ص');
});

test('the same in English', () => {
  expect(nextSlotLabel('2026-11-22T13:00:00Z', NOW, 'en')).toBe('Today 4:00 PM');
  expect(nextSlotLabel('2026-11-23T07:00:00Z', NOW, 'en')).toBe('Tomorrow 10:00 AM');
  expect(nextSlotLabel('2026-11-26T06:00:00Z', NOW, 'en')).toBe('Thursday 9:00 AM');
});

test('a time just after midnight belongs to the next Riyadh day', () => {
  expect(nextSlotLabel('2026-11-22T21:30:00Z', NOW, 'en')).toBe('Tomorrow 12:30 AM');
});
