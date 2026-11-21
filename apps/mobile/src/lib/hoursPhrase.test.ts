import { setLanguage } from '@/i18n';

import { hoursPhrase } from './hoursPhrase';

afterEach(() => setLanguage('ar'));

test('Arabic agrees the noun with the count', () => {
  expect(hoursPhrase(1, 'ar')).toBe('ساعة');
  expect(hoursPhrase(2, 'ar')).toBe('ساعتين');
  expect(hoursPhrase(3, 'ar')).toBe('٣ ساعات');
  expect(hoursPhrase(10, 'ar')).toBe('١٠ ساعات');
  expect(hoursPhrase(11, 'ar')).toBe('١١ ساعة');
});

test('English singular and plural, Latin digits', async () => {
  await setLanguage('en');
  expect(hoursPhrase(1, 'en')).toBe('1 hour');
  expect(hoursPhrase(2, 'en')).toBe('2 hours');
  expect(hoursPhrase(24, 'en')).toBe('24 hours');
});
