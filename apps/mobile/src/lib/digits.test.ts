import { localDigits, toLatinDigits } from './digits';

test('Arabic-Indic and Persian digits become Latin', () => {
  expect(toLatinDigits('٠٥٠١٢٣٤٥٦٧')).toBe('0501234567');
  expect(toLatinDigits('۰۱۲۳۴۵۶۷۸۹')).toBe('0123456789');
  expect(toLatinDigits('ab ١ c')).toBe('ab 1 c');
  expect(toLatinDigits('')).toBe('');
});

test('localDigits follows the language', () => {
  expect(localDigits('200', 'ar')).toBe('٢٠٠');
  expect(localDigits('200', 'en')).toBe('200');
});
