import { setLanguage } from '@/i18n';

import { countText } from './count';

afterAll(async () => { await setLanguage('ar'); });

test('Arabic counted nouns: one, two, three to ten, eleven and up, and a hundred', async () => {
  await setLanguage('ar');
  expect([1, 2, 3, 10, 11, 99, 100, 103].map((n) => countText('admin.servicesN', n))).toEqual([
    'خدمة واحدة', 'خدمتان', '٣ خدمات', '١٠ خدمات', '١١ خدمة', '٩٩ خدمة', '١٠٠ خدمة', '١٠٣ خدمات',
  ]);
  expect([1, 2, 5, 12].map((n) => countText('bizCal.bookings', n))).toEqual(['حجز واحد', 'حجزان', '٥ حجوزات', '١٢ حجزًا']);
  // A hundred and up: no tanween after 100, 101, 102, 200 (١٠٠ حجز), tanween again for 111 (١١١ حجزًا).
  expect([100, 101, 102, 103, 111, 200].map((n) => countText('bizCal.bookings', n))).toEqual(['١٠٠ حجز', '١٠١ حجز', '١٠٢ حجز', '١٠٣ حجوزات', '١١١ حجزًا', '٢٠٠ حجز']);
  expect(countText('bizEd.affected', 100)).toBe('١٠٠ حجز قادم يحتاج متابعة.');
  expect(countText('bizClients.noShowsN', 2)).toBe('لم يحضر مرتين');
  expect(countText('bizClients.visitsN', 0)).toBe('٠ زيارات');
  expect(countText('bizEd.affected', 11)).toBe('١١ حجزًا قادمًا يحتاج متابعة.');
});

test('English: one or many', async () => {
  await setLanguage('en');
  expect([1, 2, 11].map((n) => countText('admin.servicesN', n))).toEqual(['1 service', '2 services', '11 services']);
  await setLanguage('ar');
});
