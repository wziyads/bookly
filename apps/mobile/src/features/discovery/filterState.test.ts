import { cleanDigits, maxPriceNumber } from './filterState';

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
