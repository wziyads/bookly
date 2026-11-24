import { cleanDigits, emptyFilters, homeVisitOffered, maxPriceNumber, RATING_CHOICES } from './filterState';

test('digits: Arabic-Indic accepted, anything else dropped', () => {
  expect(cleanDigits('٢٠x٠ ر.س')).toBe('200');
  expect(cleanDigits('abc')).toBe('');
});
test('capped at six digits', () => expect(cleanDigits('1234567890')).toBe('123456'));
test('empty and 0 mean no maximum', () => {
  expect(maxPriceNumber('')).toBeUndefined();
  expect(maxPriceNumber('0')).toBeUndefined();
  expect(maxPriceNumber('000')).toBeUndefined();
  expect(maxPriceNumber('٢٠٠')).toBe(200);
});

test('the new filters start empty', () => {
  expect(emptyFilters('spa')).toEqual(expect.objectContaining({ district: null, homeVisit: false, minRating: null }));
  expect(RATING_CHOICES).toEqual([4, 4.5]);
});

test('home visits are offered for all categories, barber and event services only', () => {
  for (const c of [null, 'barber', 'event_service']) expect(homeVisitOffered(c)).toBe(true);
  for (const c of ['spa', 'pet_clinic', 'venue']) expect(homeVisitOffered(c)).toBe(false);
});
