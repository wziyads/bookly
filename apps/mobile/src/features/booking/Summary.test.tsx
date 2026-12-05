import { screen } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import type { BusinessDetail } from '@/data/types';
import { ar } from '@/i18n/ar';
import { hoursPhrase } from '@/lib/hoursPhrase';
import { memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { Summary, type SummaryData } from './Summary';

const NOW = new Date(TEST_NOW).getTime();
const at = (ms: number) => new Date(NOW + ms).toISOString();
const MIN = 60_000;
const HOUR = 3_600_000;

async function render(startInMs: number, opts: { hours?: number; home?: boolean; visit?: boolean } = {}) {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const found = await backend.getBusiness(SEED.ids.barber);
  const business: BusinessDetail = { ...found, cancelFreeHours: opts.hours ?? 2 };
  const service = business.services[0];
  const data: SummaryData = {
    business, service, slot: { start: at(startInMs), end: at(startInMs + 30 * MIN), staffIds: [] }, person: 'سارة', staff: 'خالد',
    home: opts.home ? { address: 'حي الخليج', fee: 10 } : null, visit: opts.visit,
  };
  await renderWithProviders(<Summary data={data} />);
}
const late = ar.booking.lateOnBooking.replace('{{hours}}', hoursPhrase(2, 'ar'));
const lateHome = ar.booking.lateOnBookingHome.replace('{{hours}}', hoursPhrase(2, 'ar'));
const rule = ar.booking.cancelRule.replace('{{hours}}', hoursPhrase(2, 'ar'));

test('inside the free window the late note replaces the rule line', async () => {
  await render(35 * MIN);
  expect(screen.getByText(late)).toBeTruthy();
  expect(screen.queryByText(rule)).toBeNull();
});

test('outside the free window the rule line shows and there is no late note', async () => {
  await render(3 * HOUR);
  expect(screen.getByText(rule)).toBeTruthy();
  expect(screen.queryByText(late)).toBeNull();
});

test('a home visit inside the window gets the home wording', async () => {
  await render(35 * MIN, { home: true });
  expect(screen.getByText(lateHome)).toBeTruthy();
  expect(screen.queryByText(late)).toBeNull();
});

test('exactly at the free-cancel moment it is already late', async () => {
  await render(2 * HOUR);
  expect(screen.getByText(late)).toBeTruthy();
});

test('with no free hours there is no late note', async () => {
  await render(35 * MIN, { hours: 0 });
  expect(screen.queryByText(late)).toBeNull();
});

test('a free site visit shows neither the rule line nor the late note', async () => {
  await render(35 * MIN, { visit: true });
  expect(screen.queryByText(late)).toBeNull();
  expect(screen.queryByText(rule)).toBeNull();
});
