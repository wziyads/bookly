import { screen } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { renderWithProviders } from '@/test/render';

import { StatusBanner } from './StatusBanner';

test('a rejected business sees that it was not approved, and why', async () => {
  await renderWithProviders(<StatusBanner status="rejected" note="السجل التجاري لا يطابق الاسم" />);
  expect(screen.getByText(ar.biz.rejected)).toBeTruthy();
  expect(screen.getByText(ar.biz.reason.replace('{{note}}', 'السجل التجاري لا يطابق الاسم'))).toBeTruthy();
});

test('a suspended business sees that customers cannot find it, and why', async () => {
  await renderWithProviders(<StatusBanner status="suspended" note="شكاوى متكررة" />);
  expect(screen.getByText(ar.biz.suspended)).toBeTruthy();
  expect(screen.getByText(ar.biz.reason.replace('{{note}}', 'شكاوى متكررة'))).toBeTruthy();
});

test('without a reason, only the headline shows', async () => {
  await renderWithProviders(<StatusBanner status="suspended" note="" />);
  expect(screen.getByText(ar.biz.suspended)).toBeTruthy();
  expect(screen.queryByText(/^السبب/)).toBeNull();
});
