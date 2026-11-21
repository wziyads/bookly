import { screen } from '@testing-library/react-native';

import type { BookingStatus } from '@/data/types';
import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';
import { renderWithProviders } from '@/test/render';

import { StatusBadge } from './StatusBadge';

const statuses = Object.keys(ar.bookings.status) as BookingStatus[];

test('there is a text for every status', () => expect(statuses).toHaveLength(6));

test.each(statuses)('%s has its Arabic text', async (status) => {
  await renderWithProviders(<StatusBadge status={status} />);
  expect(screen.getByText(ar.bookings.status[status])).toBeTruthy();
});

test.each(statuses)('%s has its English text', async (status) => {
  await renderWithProviders(<StatusBadge status={status} />, { lang: 'en' });
  expect(screen.getByText(en.bookings.status[status])).toBeTruthy();
});
