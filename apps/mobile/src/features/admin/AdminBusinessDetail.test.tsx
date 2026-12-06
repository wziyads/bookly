import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { PENDING_SAMPLE } from '@/data/demo/admin';
import { SEED } from '@/data/demo/seed';
import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';
import { AppError } from '@/lib/errors';
import { aqk } from '@/state/adminQueries';
import { memoryStorage, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';
import { adminWithBusiness, adminWithClosedBusiness, NOTE } from '@/test/resubmitted';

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
  expect(await screen.findByText('يبقى حجز قادم واحد قائمًا، ويراه العميل في حجوزاته.')).toBeTruthy();
});

// Plan 31: the sentence agrees with the count (one, two, then the rest), in both languages; with none it is left out.
describe('the suspend notice agrees with the number of upcoming bookings', () => {
  const withUpcoming = (backend: ReturnType<typeof newBackend>, n: number) => {
    const real = backend.admin.listBusinesses.bind(backend.admin);
    jest.spyOn(backend.admin, 'listBusinesses').mockImplementation(async (s) =>
      (await real(s)).map((b) => (b.id === SEED.ids.barber ? { ...b, upcoming: n } : b)));
  };
  test.each([
    [0, null],
    [2, 'يبقى حجزان قادمان قائمين، ويراهما العملاء في حجوزاتهم.'],
    [3, 'تبقى الحجوزات القادمة (٣) قائمة، ويراها العملاء في حجوزاتهم.'],
    [11, 'تبقى الحجوزات القادمة (١١) قائمة، ويراها العملاء في حجوزاتهم.'],
    [100, 'تبقى الحجوزات القادمة (١٠٠) قائمة، ويراها العملاء في حجوزاتهم.'],
  ])('Arabic, %i', async (n, text) => {
    setMockParams({ id: SEED.ids.barber });
    const backend = newBackend();
    withUpcoming(backend, n);
    await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true });
    await fireEvent.press(await screen.findByRole('button', { name: ar.admin.suspend }));
    expect(await screen.findByText(ar.admin.suspendTitle)).toBeTruthy();
    if (text) expect(screen.getByText(text)).toBeTruthy();
    else expect(screen.queryByText(/الحجوزات القادمة|حجز قادم|حجزان قادمان/)).toBeNull();
  });
  test.each([
    [1, 'Its 1 upcoming booking stays booked, and the customer still sees it.'],
    [2, 'Its upcoming bookings (2) stay booked, and customers still see them.'],
  ])('English, %i', async (n, text) => {
    setMockParams({ id: SEED.ids.barber });
    const backend = newBackend();
    withUpcoming(backend, n);
    await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true, lang: 'en' });
    await fireEvent.press(await screen.findByRole('button', { name: en.admin.suspend }));
    expect(await screen.findByText(text)).toBeTruthy();
  });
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

describe('Plan 28: approval is of the details shown', () => {
  test('the message says the owner changed the details, and to check them before deciding', () => {
    expect(ar.admin.detailsChanged).toBe('عدّل صاحب النشاط بياناته أثناء مراجعتك. راجع البيانات الجديدة ثم قرّر.');
    expect(en.admin.detailsChanged).toBe('The owner changed the business details while you were reviewing. Check the new details, then decide.');
  });

  test('approving sends the name, CR and licence the screen shows ("" for none)', async () => {
    setMockParams({ id: PENDING_SAMPLE.id });
    const backend = newBackend();
    const spy = jest.spyOn(backend.admin, 'setBusinessStatus');
    await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true });
    await fireEvent.press(await screen.findByRole('button', { name: ar.admin.approve }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith(PENDING_SAMPLE.id, 'approved', undefined,
      { nameAr: PENDING_SAMPLE.nameAr, crNumber: PENDING_SAMPLE.crNumber, vetLicence: '' }));
  });

  test('reinstating a pet clinic sends its licence', async () => {
    setMockParams({ id: SEED.ids.petClinic });
    const backend = newBackend();
    await backend.verifyCode('+966500000001', '123456');
    await backend.admin.setBusinessStatus(SEED.ids.petClinic, 'suspended', 'مراجعة');
    const shown = (await backend.admin.listBusinesses()).find((b) => b.id === SEED.ids.petClinic)!;
    const spy = jest.spyOn(backend.admin, 'setBusinessStatus');
    await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true });
    await fireEvent.press(await screen.findByRole('button', { name: ar.admin.reinstate }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith(SEED.ids.petClinic, 'approved', undefined,
      { nameAr: shown.nameAr, crNumber: shown.crNumber, vetLicence: 'VET-2025/041' }));
  });

  test('details changed since the list loaded: the admin is told, the new details show (in the home tabs too), and approving again sends them', async () => {
    setMockParams({ id: PENDING_SAMPLE.id });
    const backend = newBackend();
    const RENAMED = 'صالون الريادة الحديث';
    let renamed = false;
    const real = backend.admin.listBusinesses.bind(backend.admin);
    jest.spyOn(backend.admin, 'listBusinesses').mockImplementation(async (s) =>
      (await real(s)).map((b) => (renamed && b.id === PENDING_SAMPLE.id ? { ...b, nameAr: RENAMED } : b)));
    const spy = jest.spyOn(backend.admin, 'setBusinessStatus').mockImplementationOnce(async () => {
      renamed = true; // the owner renamed it while the admin was reading
      throw new AppError('details_changed');
    });
    const { queryClient } = await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true });
    queryClient.setQueryData(aqk.businesses('pending'), []); // AdminHome's waiting tab, read before the owner's edit
    await fireEvent.press(await screen.findByRole('button', { name: ar.admin.approve }));
    expect(await screen.findByText(ar.admin.detailsChanged)).toBeTruthy();
    expect(await screen.findByText(RENAMED)).toBeTruthy();
    expect(queryClient.getQueryState(aqk.businesses('pending'))?.isInvalidated).toBe(true);
    spy.mockResolvedValueOnce(undefined);
    await fireEvent.press(screen.getByRole('button', { name: ar.admin.approve }));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(PENDING_SAMPLE.id, 'approved', undefined,
      { nameAr: RENAMED, crNumber: PENDING_SAMPLE.crNumber, vetLicence: '' }));
  });
});

describe('Plan 28: the Arabic name an admin approves is shown in English too', () => {
  test('in English, with an English name in the banner, the Arabic name shows as a fact', async () => {
    setMockParams({ id: PENDING_SAMPLE.id });
    await renderWithProviders(<AdminBusinessDetail />, { signedIn: true, lang: 'en' });
    expect(await screen.findByText(PENDING_SAMPLE.nameEn)).toBeTruthy();
    expect(screen.getByText(en.admin.nameAr)).toBeTruthy();
    expect(screen.getByText(PENDING_SAMPLE.nameAr)).toBeTruthy();
  });

  test('in Arabic the banner already shows it: no second copy', async () => {
    setMockParams({ id: PENDING_SAMPLE.id });
    await renderWithProviders(<AdminBusinessDetail />, { signedIn: true });
    expect(await screen.findAllByText(PENDING_SAMPLE.nameAr)).toHaveLength(1);
    expect(screen.queryByText(ar.admin.nameAr)).toBeNull();
  });

  test('in English without an English name the banner shows the Arabic name, and no fact repeats it', async () => {
    const { backend, id } = await adminWithBusiness('resubmitted');
    const real = backend.admin.listBusinesses.bind(backend.admin);
    jest.spyOn(backend.admin, 'listBusinesses').mockImplementation(async (s) =>
      (await real(s)).map((b) => (b.id === id ? { ...b, nameEn: ' ' } : b)));
    setMockParams({ id });
    await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true, lang: 'en' });
    expect(await screen.findAllByText('صالون التجربة')).toHaveLength(1);
    expect(screen.queryByText(en.admin.nameAr)).toBeNull();
  });

  test('the label reads «الاسم بالعربية» / "Arabic name"', () => {
    expect(ar.admin.nameAr).toBe('الاسم بالعربية');
    expect(en.admin.nameAr).toBe('Arabic name');
  });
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

test('shows the district in both languages (Plan 52)', async () => {
  setMockParams({ id: SEED.ids.barber });
  await renderWithProviders(<AdminBusinessDetail />, { signedIn: true });
  expect(await screen.findByText(/حي الصفراء/)).toBeTruthy();
  expect(screen.getByText(ar.bizSet.districtEn)).toBeTruthy();
  expect(screen.getByText('Al Safra')).toBeTruthy();
});

test('a closed business shows its status and no decision buttons (Plan 54)', async () => {
  const { backend, id } = await adminWithClosedBusiness();
  setMockParams({ id });
  await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true });
  expect(await screen.findByText(ar.admin.tabs.closed)).toBeTruthy();
  for (const label of [ar.admin.approve, ar.admin.reinstate, ar.admin.suspend, ar.admin.reject]) {
    expect(screen.queryByRole('button', { name: label })).toBeNull();
  }
});
