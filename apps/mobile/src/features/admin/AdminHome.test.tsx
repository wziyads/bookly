import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { PENDING_SAMPLE } from '@/data/demo/admin';
import { ar } from '@/i18n/ar';
import { memoryStorage, mockRouter, renderWithProviders, TEST_NOW } from '@/test/render';

import { AdminGate } from './AdminGate';
import { AdminHome } from './AdminHome';

test('someone who is not an admin is sent home', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage(), admin: false });
  await renderWithProviders(<AdminGate><Text>secret</Text></AdminGate>, { backend, signedIn: true });
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
  expect(screen.queryByText('secret')).toBeNull();
});

test('an admin passes the gate', async () => {
  await renderWithProviders(<AdminGate><Text>secret</Text></AdminGate>, { signedIn: true });
  expect(await screen.findByText('secret')).toBeTruthy();
});

test('the home opens on businesses waiting for approval, with a count, and filters by status', async () => {
  await renderWithProviders(<AdminHome />, { signedIn: true });
  expect(await screen.findByText(PENDING_SAMPLE.nameAr)).toBeTruthy();
  expect(screen.getByText(ar.admin.waiting.replace('{{count}}', '١'))).toBeTruthy();
  expect(screen.queryByText('صالون الأناقة للرجال')).toBeNull();
  await fireEvent.press(screen.getByRole('radio', { name: ar.admin.tabs.approved }));
  expect(await screen.findByText('صالون الأناقة للرجال')).toBeTruthy();
  expect(screen.queryByText(PENDING_SAMPLE.nameAr)).toBeNull();
});

test('a business card opens its review screen; the reference-data links are there', async () => {
  await renderWithProviders(<AdminHome />, { signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: new RegExp(PENDING_SAMPLE.nameAr) }));
  expect(mockRouter.push).toHaveBeenCalledWith(`/admin/business/${PENDING_SAMPLE.id}`);
  for (const label of [ar.admin.calendar, ar.admin.cities, ar.admin.categories]) expect(screen.getByRole('button', { name: label })).toBeTruthy();
});

test('the reviews link opens the reviews screen', async () => {
  await renderWithProviders(<AdminHome />, { signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.reviews.title }));
  expect(mockRouter.push).toHaveBeenCalledWith('/admin/reviews');
});

test('a venue shows its venue type in the list (Plan 17)', async () => {
  await renderWithProviders(<AdminHome />, { signedIn: true });
  await fireEvent.press(await screen.findByRole('radio', { name: ar.admin.tabs.approved }));
  expect(await screen.findByText('قاعة الريان للاحتفالات')).toBeTruthy();
  expect(screen.getByText(ar.admin.venueTypeLine.replace('{{type}}', ar.venue.type.hall))).toBeTruthy();
  // Other businesses have none.
  expect(screen.getAllByText(new RegExp(ar.admin.venueTypeLine.replace('{{type}}', '')))).toHaveLength(1);
});
