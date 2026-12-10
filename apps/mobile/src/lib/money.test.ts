import { formatSar } from './money';

test('formatSar', () => {
  expect(formatSar(40, 'en')).toBe('SAR\u00a040');
  expect(formatSar(40, 'ar')).toBe('٤٠\u00a0ر.س');
  expect(formatSar(37.5, 'en')).toBe('SAR\u00a037.50');
  expect(formatSar(37.5, 'ar')).toBe('٣٧٫٥٠\u00a0ر.س');
  expect(formatSar(0, 'en')).toBe('SAR\u00a00');
  expect(formatSar(1250, 'en')).toBe('SAR\u00a01,250');
});

test('a line never breaks between the number and its unit: they are joined by a no-break space', () => {
  for (const lang of ['ar', 'en'] as const) {
    for (const amount of [30, 37.5, 1250]) expect(formatSar(amount, lang)).not.toContain(' ');
  }
});
