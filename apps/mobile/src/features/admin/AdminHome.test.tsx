import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { PENDING_SAMPLE } from '@/data/demo/admin';
import { ar } from '@/i18n/ar';
import { memoryStorage, mockRouter, renderWithProviders, TEST_NOW } from '@/test/render';
import { adminWithBusiness, NOTE } from '@/test/resubmitted';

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

describe('Plan 26: resubmissions in the list', () => {
  const home = async (state: Parameters<typeof adminWithBusiness>[0], tab = ar.admin.tabs.pending) => {
    const { backend } = await adminWithBusiness(state);
    await renderWithProviders(<AdminHome />, { backend, signedIn: true });
    await fireEvent.press(await screen.findByRole('radio', { name: tab }));
    await screen.findByText('صالون التجربة');
  };

  test('a resubmitted business shows the tag and its earlier reason', async () => {
    await home('resubmitted');
    expect(screen.getByText(ar.admin.resubmitted)).toBeTruthy();
    expect(screen.getByText(ar.admin.earlierNote.replace('{{note}}', NOTE))).toBeTruthy();
  });

  test('a first sign-up shows neither', async () => {
    await renderWithProviders(<AdminHome />, { signedIn: true });
    expect(await screen.findByText(PENDING_SAMPLE.nameAr)).toBeTruthy();
    expect(screen.queryByText(ar.admin.resubmitted)).toBeNull();
    expect(screen.queryByText(/السبب السابق/)).toBeNull();
  });

  test('a rejected business shows its reason as before', async () => {
    await home('rejected', ar.admin.tabs.rejected);
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(screen.queryByText(ar.admin.resubmitted)).toBeNull();
    expect(screen.queryByText(/السبب السابق/)).toBeNull();
  });
});

test('a resubmitted business with no earlier reason (before 0050) shows the tag and no reason line', async () => {
  const { backend, id } = await adminWithBusiness('resubmitted');
  const real = backend.admin.listBusinesses.bind(backend.admin);
  jest.spyOn(backend.admin, 'listBusinesses').mockImplementation(async (s) =>
    (await real(s)).map((b) => (b.id === id ? { ...b, statusNote: '' } : b)));
  await renderWithProviders(<AdminHome />, { backend, signedIn: true });
  await screen.findByText('صالون التجربة');
  expect(screen.getByText(ar.admin.resubmitted)).toBeTruthy();
  expect(screen.queryByText(/السبب السابق/)).toBeNull();
});

test('the card reads the tag and the earlier reason to a screen reader', async () => {
  const { backend } = await adminWithBusiness('resubmitted');
  await renderWithProviders(<AdminHome />, { backend, signedIn: true });
  const card = await screen.findByRole('button', { name: new RegExp('صالون التجربة') });
  expect(card.props.accessibilityLabel).toContain(`${ar.admin.resubmitted}، ${ar.admin.earlierNote.replace('{{note}}', NOTE)}`);
});
