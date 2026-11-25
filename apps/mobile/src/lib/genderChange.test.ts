import { setLanguage } from '@/i18n';

import { genderChangeHave } from './genderChange';

afterEach(() => setLanguage('ar'));

test('Arabic counts agree with the noun', () => {
  expect(genderChangeHave(1, 'ar')).toMatch(/^لديك حجز قادم واحد/);
  expect(genderChangeHave(2, 'ar')).toMatch(/^لديك حجزان قادمان/);
  expect(genderChangeHave(3, 'ar')).toMatch(/^لديك ٣ حجوزات قادمة/);
  expect(genderChangeHave(11, 'ar')).toMatch(/^لديك ١١ حجزًا قادمًا/);
});

// Plan 31: the same rule as every other count (i18n/count.ts): the last two digits decide.
test('past a hundred, the last two digits decide, as for every other count', () => {
  expect(genderChangeHave(103, 'ar')).toMatch(/^لديك ١٠٣ حجوزات قادمة/);
  expect(genderChangeHave(110, 'ar')).toMatch(/^لديك ١١٠ حجوزات قادمة/);
  expect(genderChangeHave(111, 'ar')).toMatch(/^لديك ١١١ حجزًا قادمًا/);
  expect(genderChangeHave(99, 'ar')).toMatch(/^لديك ٩٩ حجزًا قادمًا/);
});

test('English singular and plural', async () => {
  await setLanguage('en');
  expect(genderChangeHave(1, 'en')).toMatch(/^You have 1 upcoming booking /);
  expect(genderChangeHave(3, 'en')).toMatch(/^You have 3 upcoming bookings /);
});
