import { screen } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import { ar } from '@/i18n/ar';
import { hoursPhrase } from '@/lib/hoursPhrase';
import { memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { VenueSummaryCard } from './VenueSummary';
import { placeVars } from './venueText';

async function render(startInMs: number, lang: 'ar' | 'en' = 'ar') {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const business = { ...(await backend.getBusiness(SEED.ids.venue)), cancelFreeHours: 48 };
  const start = new Date(new Date(TEST_NOW).getTime() + startInMs).toISOString();
  await renderWithProviders(
    <VenueSummaryCard data={{
      business, day: '2026-11-22', sessionName: 'مسائية', startTime: '18:00', endTime: '23:00', start, sections: ['male', 'female'], guests: 20,
      lines: [], total: 0, termsVersion: null,
    }} />,
    { lang },
  );
  return business;
}
const hours = hoursPhrase(48, 'ar');

test('a session starting inside the free window shows the late note with the place', async () => {
  const business = await render(10 * 3_600_000);
  const late = ar.venue.lateOnBooking.replace('{{hours}}', hours).replace('{{place}}', placeVars(business.venueType).place);
  expect(screen.getByText(late)).toBeTruthy();
  expect(screen.queryByText(ar.venue.cancelRule.replace('{{hours}}', hours))).toBeNull();
});

test('a later session shows the rule line', async () => {
  await render(5 * 24 * 3_600_000);
  expect(screen.getByText(ar.venue.cancelRule.replace('{{hours}}', hours))).toBeTruthy();
});

test('both sections are listed with the comma of the language', async () => {
  await render(5 * 24 * 3_600_000);
  expect(screen.getByText('قسم الرجال، قسم النساء')).toBeTruthy();
});

test('the same in English', async () => {
  await render(5 * 24 * 3_600_000, 'en');
  expect(screen.getByText("Men's section, Women's section")).toBeTruthy();
});
