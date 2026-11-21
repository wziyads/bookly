import { formatSar } from './money';

test('formatSar', () => {
  expect(formatSar(40, 'en')).toBe('SAR 40');
  expect(formatSar(40, 'ar')).toBe('٤٠ ر.س');
  expect(formatSar(37.5, 'en')).toBe('SAR 37.50');
  expect(formatSar(37.5, 'ar')).toBe('٣٧٫٥٠ ر.س');
  expect(formatSar(0, 'en')).toBe('SAR 0');
  expect(formatSar(1250, 'en')).toBe('SAR 1,250');
});
