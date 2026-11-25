import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { PENDING_SAMPLE } from '@/data/demo/admin';
import { SEED } from '@/data/demo/seed';
import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { memoryStorage, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';
import { adminWithBusiness, NOTE } from '@/test/resubmitted';

import { AdminBusinessDetail } from './AdminBusinessDetail';

const newBackend = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });

test('shows who owns the business and what it has', async () => {
  setMockParams({ id: PENDING_SAMPLE.id });
  await renderWithProviders(<AdminBusinessDetail />, { signedIn: true });
  expect(await screen.findByText(PENDING_SAMPLE.ownerName)).toBeTruthy();
  expect(screen.getByText(PENDING_SAMPLE.ownerPhone)).toBeTruthy();
  expect(screen.getByText(PENDING_SAMPLE.crNumber)).toBeTruthy();
  expect(screen.getByText(ar.serves.men)).toBeTruthy();
});

test('approving a pending business moves it to approved', async () => {
  setMockParams({ id: PENDING_SAMPLE.id });
  const backend = newBackend();
  await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.admin.approve }));
  await waitFor(async () => expect((await backend.admin.listBusinesses('approved')).some((b) => b.id === PENDING_SAMPLE.id)).toBe(true));
  expect(await screen.findByRole('button', { name: ar.admin.suspend })).toBeTruthy();
});

test('rejecting without a reason is stopped before reaching the server', async () => {
  setMockParams({ id: PENDING_SAMPLE.id });
  const backend = newBackend();
  const spy = jest.spyOn(backend.admin, 'setBusinessStatus');
  await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.admin.reject }));
  await fireEvent.press(screen.getByRole('button', { name: ar.admin.rejectConfirm }));
  expect(await screen.findByText(ar.errors.note_required)).toBeTruthy();
  expect(spy).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText(ar.admin.reason), 'السجل التجاري لا يطابق الاسم');
  await fireEvent.press(screen.getByRole('button', { name: ar.admin.rejectConfirm }));
  await waitFor(() => expect(spy).toHaveBeenCalledWith(PENDING_SAMPLE.id, 'rejected', 'السجل التجاري لا يطابق الاسم'));
});

test('the suspend dialog says how many upcoming bookings stay booked', async () => {
  setMockParams({ id: SEED.ids.barber });
  const backend = newBackend();
  await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true });
  await backend.createBooking({ serviceId: SEED.ids.barberHaircut, start: '2026-11-22T13:00:00.000Z' });
  await fireEvent.press(await screen.findByRole('button', { name: ar.admin.suspend }));
  expect(await screen.findByText(ar.admin.suspendBookings.replace('{{bookings}}', ar.admin.upcomingN.one))).toBeTruthy();
});

test('the reason field closes the keyboard on Return, and cancelling clears the error', async () => {
  setMockParams({ id: PENDING_SAMPLE.id });
  await renderWithProviders(<AdminBusinessDetail />, { signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.admin.reject }));
  expect(screen.getByLabelText(ar.admin.reason).props.submitBehavior).toBe('blurAndSubmit');
  await fireEvent.press(screen.getByRole('button', { name: ar.admin.rejectConfirm }));
  expect(await screen.findByText(ar.errors.note_required)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.admin.keep }));
  expect(screen.queryByText(ar.errors.note_required)).toBeNull();
});

test('a business that is gone, or whose status just changed, gets an admin message', async () => {
  setMockParams({ id: '00000000-0000-4000-8000-b00000009999' });
  const first = await renderWithProviders(<AdminBusinessDetail />, { signedIn: true });
  expect(await screen.findByText(ar.admin.notFound)).toBeTruthy();
  first.unmount();

  setMockParams({ id: PENDING_SAMPLE.id });
  const backend = newBackend();
  jest.spyOn(backend.admin, 'setBusinessStatus').mockRejectedValue(new AppError('invalid_transition'));
  await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.admin.approve }));
  expect(await screen.findByText(ar.admin.staleStatus)).toBeTruthy();
});

describe('Plan 26: resubmissions on the detail screen', () => {
  const open = async (state: Parameters<typeof adminWithBusiness>[0]) => {
    const { backend, id } = await adminWithBusiness(state);
    setMockParams({ id });
    await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true });
    await screen.findByText('صالون التجربة');
  };

  test('a resubmitted business shows the tag and labels its note as the earlier reason', async () => {
    await open('resubmitted');
    expect(screen.getByText(ar.admin.resubmitted)).toBeTruthy();
    expect(screen.getByText(ar.admin.earlierReason)).toBeTruthy();
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(screen.queryByText(ar.admin.noteLabel)).toBeNull();
  });

  test('a rejected business keeps today\'s label and no tag', async () => {
    await open('rejected');
    expect(screen.getByText(ar.admin.noteLabel)).toBeTruthy();
    expect(screen.queryByText(ar.admin.resubmitted)).toBeNull();
  });

  test('a first sign-up shows no note and no tag', async () => {
    setMockParams({ id: PENDING_SAMPLE.id });
    await renderWithProviders(<AdminBusinessDetail />, { signedIn: true });
    await screen.findByText(PENDING_SAMPLE.ownerName);
    expect(screen.queryByText(ar.admin.resubmitted)).toBeNull();
    expect(screen.queryByText(ar.admin.earlierReason)).toBeNull();
  });

  test('an approved business with a note shows no tag', async () => {
    const { backend, id } = await adminWithBusiness('resubmitted');
    await backend.admin.setBusinessStatus(id, 'approved');
    const real = backend.admin.listBusinesses.bind(backend.admin);
    jest.spyOn(backend.admin, 'listBusinesses').mockImplementation(async (s) =>
      (await real(s)).map((b) => (b.id === id ? { ...b, statusNote: NOTE } : b)));
    setMockParams({ id });
    await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true });
    expect(await screen.findByText(NOTE)).toBeTruthy();
    expect(screen.queryByText(ar.admin.resubmitted)).toBeNull();
    expect(screen.queryByText(ar.admin.earlierReason)).toBeNull();
    expect(screen.getByText(ar.admin.noteLabel)).toBeTruthy();
  });
});
