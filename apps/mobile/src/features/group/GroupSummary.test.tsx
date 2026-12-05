import { screen } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import { ar } from '@/i18n/ar';
import { hoursPhrase } from '@/lib/hoursPhrase';
import { memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { GroupSummary } from './GroupSummary';

async function render(startInMs: number) {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const business = await backend.getBusiness(SEED.ids.barber);
  const start = new Date(new Date(TEST_NOW).getTime() + startInMs).toISOString();
  const people = [{ key: 'a', label: 'أنت', service: business.services[0] }, { key: 'b', label: 'سارة', service: business.services[0] }];
  await renderWithProviders(<GroupSummary data={{ business: { ...business, cancelFreeHours: 2 }, start, arrangement: 'together', people }} />);
}
const late = ar.booking.lateOnBooking.replace('{{hours}}', hoursPhrase(2, 'ar'));
const rule = ar.booking.cancelRule.replace('{{hours}}', hoursPhrase(2, 'ar'));

test('a group whose first start is inside the free window shows the late note', async () => {
  await render(35 * 60_000);
  expect(screen.getByText(late)).toBeTruthy();
  expect(screen.queryByText(rule)).toBeNull();
});

test('a group starting later shows the rule line', async () => {
  await render(3 * 3_600_000);
  expect(screen.getByText(rule)).toBeTruthy();
  expect(screen.queryByText(late)).toBeNull();
});
