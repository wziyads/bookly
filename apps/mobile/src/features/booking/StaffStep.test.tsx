import { screen } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import type { BusinessDetail } from '@/data/types';
import { memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { StaffStep } from './StaffStep';

const { ids } = SEED;

/** The barber's team step, with the team's titles adjusted. */
async function render(lang: 'ar' | 'en', patch: (b: BusinessDetail) => BusinessDetail = (b) => b) {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const business = patch(await backend.getBusiness(ids.barber));
  const service = business.services.find((s) => s.id === ids.barberHaircut)!;
  return renderWithProviders(<StaffStep business={business} service={service} staffId="any" onChange={() => {}} onContinue={() => {}} />, { backend, lang });
}
const withTitles = (titleEn: string) => (b: BusinessDetail): BusinessDetail => ({ ...b, staff: b.staff.map((m) => ({ ...m, titleEn })) });

// Plan 59 (0071): a team member's job title in English where the business gave one.
describe("a team member's job title on the team step", () => {
  test('in English it shows the English title', async () => {
    await render('en');
    expect(await screen.findByText('Senior barber')).toBeTruthy();
    expect(screen.queryByText('حلاق أول')).toBeNull();
  });
  test('in English with no English title it shows the Arabic one', async () => {
    await render('en', withTitles(''));
    expect(await screen.findByText('حلاق أول')).toBeTruthy();
  });
  test('in Arabic the Arabic shows even when English exists', async () => {
    await render('ar');
    expect(await screen.findByText('حلاق أول')).toBeTruthy();
    expect(screen.queryByText('Senior barber')).toBeNull();
  });
});
