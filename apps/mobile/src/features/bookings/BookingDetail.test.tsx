import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import type { MyBooking } from '@/data/types';
import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { makeBooking, riyadhAt, stubBookings } from '@/test/bookings';
import { memoryStorage, mockRouter, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

import { BookingDetail } from './BookingDetail';

const newBackend = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });

async function open(list: MyBooking[], opts: { signedIn?: boolean; id?: string; lang?: 'ar' | 'en' } = {}) {
  const backend = newBackend();
  const stubs = stubBookings(backend, list);
  setMockParams({ id: opts.id ?? 'bk-1' });
  const r = await renderWithProviders(<BookingDetail />, { backend, signedIn: opts.signedIn ?? true, lang: opts.lang });
  return { ...r, backend, ...stubs };
}
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const warning = (hours: string) => ar.bookings.lateCancelWarning.replace('{{hours}}', hours);
const TWO_HOURS = 'ساعتين';

test('shows everything about the booking', async () => {
  await open([makeBooking({ forSelf: false, personName: 'سارة', notes: 'بدون مكياج' })]);
  expect(await screen.findByText('صالون الأناقة')).toBeTruthy();
  expect(screen.getByText('قص شعر')).toBeTruthy();
  expect(screen.getByText('سارة')).toBeTruthy();
  expect(screen.getByText('خالد')).toBeTruthy();
  expect(screen.getByText('بدون مكياج')).toBeTruthy();
  expect(screen.getByText('١٢ جمادى الآخرة ١٤٤٨ هـ، ٢٢ نوفمبر ٢٠٢٦')).toBeTruthy();
  expect(screen.getByText('١:٠٠ م – ٢:٠٠ م')).toBeTruthy();
  expect(screen.getByText('٥٠ ر.س')).toBeTruthy();
  expect(screen.getByText(ar.bookings.vat)).toBeTruthy();
  expect(screen.getByText(ar.bookings.payAtBusiness)).toBeTruthy();
  expect(screen.getByText(ar.bookings.status.confirmed)).toBeTruthy();
  expect(screen.queryByText(ar.bookings.atHome)).toBeNull();
  expect(screen.queryByText(ar.bookings.travelFee)).toBeNull();
});

test('a home visit says so, with the address, the travel fee and the total', async () => {
  await open([makeBooking({ atHome: true, travelFee: 25, homeAddress: 'حي الريان، شارع ١٢', price: 50 })]);
  expect(await screen.findByText(ar.bookings.atHome)).toBeTruthy();
  expect(screen.getByText('حي الريان، شارع ١٢')).toBeTruthy();
  expect(screen.getByText(ar.bookings.travelFee)).toBeTruthy();
  expect(screen.getByText('٢٥ ر.س')).toBeTruthy();
  expect(screen.getByText('٥٠ ر.س')).toBeTruthy();
  expect(screen.getByText(ar.bookings.total)).toBeTruthy();
  expect(screen.getByText('٧٥ ر.س')).toBeTruthy();
  expect(screen.getByText(ar.bookings.payAtVisit)).toBeTruthy();
  expect(screen.queryByText(ar.bookings.payAtBusiness)).toBeNull();
});

test('a booking without staff or notes leaves those lines out', async () => {
  await open([makeBooking({ staffName: '', notes: '' })]);
  await screen.findByText('صالون الأناقة');
  expect(screen.queryByText(ar.bookings.staff)).toBeNull();
  expect(screen.queryByText(ar.bookings.notes)).toBeNull();
});

test('book again goes to the business page', async () => {
  await open([makeBooking()]);
  await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.bookAgain }));
  expect(mockRouter.push).toHaveBeenCalledWith('/business/biz-1');
});

test('call the business opens the phone, and a failure is explained', async () => {
  const open_ = jest.spyOn(Linking, 'openURL').mockResolvedValueOnce(undefined);
  await open([makeBooking()]);
  await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.call }));
  expect(open_).toHaveBeenCalledWith('tel:+966501234567');
  open_.mockRejectedValueOnce(new Error('x'));
  await press(ar.bookings.call);
  expect(await screen.findByText(ar.bookings.callFailed)).toBeTruthy();
});

test('no call button when the business has no phone', async () => {
  await open([makeBooking({ businessPhone: null })]);
  await screen.findByText('صالون الأناقة');
  expect(screen.queryByRole('button', { name: ar.bookings.call })).toBeNull();
});

describe('looking the booking up', () => {
  test('is loading first, then found', async () => {
    const backend = newBackend();
    const { myBookings } = stubBookings(backend, [makeBooking()]);
    // Hold both list requests until the test lets them go.
    const real = myBookings.getMockImplementation()!;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    myBookings.mockImplementation(async (upcoming) => { await gate; return real(upcoming); });
    setMockParams({ id: 'bk-1' });
    await renderWithProviders(<BookingDetail />, { backend, signedIn: true });
    await waitFor(() => expect(myBookings).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText(ar.common.loading)).toBeTruthy();
    expect(screen.queryByText('صالون الأناقة')).toBeNull();
    await act(async () => { release(); });
    expect(await screen.findByText('صالون الأناقة')).toBeTruthy();
    expect(screen.queryByLabelText(ar.common.loading)).toBeNull();
  });

  test('a past booking is found too', async () => {
    await open([makeBooking({ status: 'completed', start: riyadhAt(10, '2026-11-10'), end: riyadhAt(11, '2026-11-10') })]);
    expect(await screen.findByText(ar.bookings.status.completed)).toBeTruthy();
  });

  test('an unknown id says so and leads to my bookings', async () => {
    await open([makeBooking()], { id: 'nope' });
    expect(await screen.findByText(ar.bookings.notFoundTitle)).toBeTruthy();
    await press(ar.bookings.toMyBookings);
    expect(mockRouter.replace).toHaveBeenCalledWith('/bookings');
  });

  test('an error shows the message and retry loads again', async () => {
    const backend = newBackend();
    const { myBookings } = stubBookings(backend, [makeBooking()]);
    myBookings.mockRejectedValueOnce(new AppError('network'));
    setMockParams({ id: 'bk-1' });
    await renderWithProviders(<BookingDetail />, { backend, signedIn: true });
    expect(await screen.findByText(ar.errors.network)).toBeTruthy();
    await press(ar.common.retry);
    expect(await screen.findByText('صالون الأناقة')).toBeTruthy();
  });

  test('signed out shows the sign-in prompt and returns to this booking', async () => {
    const { myBookings } = await open([makeBooking()], { signedIn: false });
    expect(await screen.findByText(ar.bookings.signInPrompt)).toBeTruthy();
    await press(ar.bookings.signIn);
    expect(mockRouter.push).toHaveBeenCalledWith('/(auth)/sign-in?returnTo=%2Fbooking%2Fbk-1');
    expect(myBookings).not.toHaveBeenCalled();
  });
});

describe('a home visit counts from when the staff member leaves', () => {
  const at = (hour: number, minutes: number) => new Date(Date.parse(riyadhAt(hour)) + minutes * 60_000).toISOString();
  const homeVisit = (start: string, busyFrom: string) =>
    makeBooking({ atHome: true, travelFee: 25, homeAddress: 'حي الريان', start, end: at(14, 0), busyFrom });
  const homeWarning = ar.bookings.lateCancelWarningHome.replace('{{hours}}', TWO_HOURS);

  test('2 h 30 away but leaving in 1 h 30: the late warning says so', async () => {
    await open([homeVisit(at(11, 30), at(10, 30))]);
    await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.cancel }));
    expect(await screen.findByText(homeWarning)).toBeTruthy();
    expect(screen.queryByText(warning(TWO_HOURS))).toBeNull();
  });

  test('leaving more than the free hours away: no warning', async () => {
    await open([homeVisit(at(12, 0), at(11, 30))]);
    await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.cancel }));
    await screen.findByText(ar.bookings.cancelTitle);
    expect(screen.queryByText(homeWarning)).toBeNull();
  });

  test('once the staff member has left there is no cancel button, and the page says why', async () => {
    await open([homeVisit(at(9, 20), at(8, 50))]);
    expect(await screen.findByText(ar.bookings.homeOnTheWay)).toBeTruthy();
    expect(screen.queryByRole('button', { name: ar.bookings.cancel })).toBeNull();
    expect(screen.getByRole('button', { name: ar.bookings.call })).toBeTruthy();
  });

  test('a visit in the shop is cancelled until its start, as before', async () => {
    await open([makeBooking({ start: at(9, 20), end: at(10, 0), busyFrom: at(9, 20) })]);
    expect(await screen.findByRole('button', { name: ar.bookings.cancel })).toBeTruthy();
    expect(screen.queryByText(ar.bookings.homeOnTheWay)).toBeNull();
  });
});

describe('who may cancel', () => {
  test('a confirmed booking that has not started can be cancelled', async () => {
    await open([makeBooking()]);
    expect(await screen.findByRole('button', { name: ar.bookings.cancel })).toBeTruthy();
  });

  test('a confirmed booking whose time has begun says the time passed instead of confirmed', async () => {
    await open([makeBooking({ start: riyadhAt(8), end: riyadhAt(9) })]);
    expect(await screen.findByText(ar.bookings.timePassed)).toBeTruthy();
    expect(screen.queryByText(ar.bookings.status.confirmed)).toBeNull();
  });

  test.each(['completed', 'no_show', 'cancelled_by_customer', 'cancelled_by_business', 'pending_payment'] as const)('%s has no cancel button', async (status) => {
    await open([makeBooking({ status })]);
    await screen.findByText('صالون الأناقة');
    expect(screen.queryByRole('button', { name: ar.bookings.cancel })).toBeNull();
  });

  test('a confirmed booking that has started has no cancel button', async () => {
    await open([makeBooking({ start: riyadhAt(8), end: riyadhAt(9, '2026-11-22') })]);
    await screen.findByText('صالون الأناقة');
    expect(screen.queryByRole('button', { name: ar.bookings.cancel })).toBeNull();
  });
});

describe('cancelling', () => {
  test('the dialog asks first, and keeping the booking changes nothing', async () => {
    const { cancelBooking } = await open([makeBooking()]);
    await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.cancel }));
    expect(await screen.findByText(ar.bookings.cancelTitle)).toBeTruthy();
    await press(ar.bookings.cancelKeep);
    await waitFor(() => expect(screen.queryByText(ar.bookings.cancelTitle)).toBeNull());
    expect(cancelBooking).not.toHaveBeenCalled();
  });

  test('1 hour away with 2 free hours shows the late warning', async () => {
    await open([makeBooking({ start: riyadhAt(10), end: riyadhAt(11) })]);
    await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.cancel }));
    expect(await screen.findByText(warning(TWO_HOURS))).toBeTruthy();
  });

  test('3 hours away with 2 free hours shows no warning', async () => {
    await open([makeBooking({ start: riyadhAt(12), end: riyadhAt(13) })]);
    await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.cancel }));
    await screen.findByText(ar.bookings.cancelTitle);
    expect(screen.queryByText(warning(TWO_HOURS))).toBeNull();
  });

  test('exactly the free hours before the start there is no warning', async () => {
    const start = riyadhAt(11); // two hours after 09:00
    const backend = newBackend();
    stubBookings(backend, [makeBooking({ start, end: riyadhAt(12) })]);
    setMockParams({ id: 'bk-1' });
    await renderWithProviders(<BookingDetail />, { backend, signedIn: true, now: () => new Date(Date.parse(start) - 2 * 3_600_000) });
    await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.cancel }));
    await screen.findByText(ar.bookings.cancelTitle);
    expect(screen.queryByText(warning(TWO_HOURS))).toBeNull();
  });

  test('a minute inside the free hours there is a warning', async () => {
    const start = riyadhAt(11);
    const backend = newBackend();
    stubBookings(backend, [makeBooking({ start, end: riyadhAt(12) })]);
    setMockParams({ id: 'bk-1' });
    await renderWithProviders(<BookingDetail />, { backend, signedIn: true, now: () => new Date(Date.parse(start) - 2 * 3_600_000 + 60_000) });
    await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.cancel }));
    expect(await screen.findByText(warning(TWO_HOURS))).toBeTruthy();
  });

  test('the warning says nothing about fees', async () => {
    expect(ar.bookings.lateCancelWarning).not.toMatch(/رسوم/);
    expect(ar.bookings.lateCancelWarningHome).not.toMatch(/رسوم/);
  });

  test('the warning follows the clock, not the device', async () => {
    // 11:00 in Riyadh is one hour before a noon booking, whatever the device zone is (tests run in New York).
    const backend = newBackend();
    stubBookings(backend, [makeBooking({ start: riyadhAt(12), end: riyadhAt(13) })]);
    setMockParams({ id: 'bk-1' });
    await renderWithProviders(<BookingDetail />, { backend, signedIn: true, now: () => new Date(riyadhAt(11) ) });
    await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.cancel }));
    expect(await screen.findByText(warning(TWO_HOURS))).toBeTruthy();
  });

  test('confirming cancels, closes the dialog and shows the booking as cancelled', async () => {
    const { cancelBooking } = await open([makeBooking()]);
    await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.cancel }));
    await press(ar.bookings.cancelConfirm);
    expect(await screen.findByText(ar.bookings.status.cancelled_by_customer)).toBeTruthy();
    expect(cancelBooking).toHaveBeenCalledWith('bk-1');
    expect(screen.queryByText(ar.bookings.cancelTitle)).toBeNull();
    expect(screen.queryByRole('button', { name: ar.bookings.cancel })).toBeNull();
  });

  test('pressing confirm twice cancels once', async () => {
    const { cancelBooking } = await open([makeBooking()]);
    let finish: () => void = () => {};
    cancelBooking.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.cancel }));
    // Both presses reach the handler before React re-renders the button as loading.
    const b = screen.getByRole('button', { name: ar.bookings.cancelConfirm });
    const tap = () => b.props.onClick({ nativeEvent: {}, persist() {} });
    await act(async () => { tap(); tap(); });
    expect(cancelBooking).toHaveBeenCalledTimes(1);
    // React Query reports the pending state on its next tick.
    await waitFor(() => expect(screen.getByRole('button', { name: ar.bookings.cancelConfirm }).props.accessibilityState).toMatchObject({ busy: true, disabled: true }));
    expect(cancelBooking).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(screen.queryByText(ar.bookings.cancelTitle)).toBeNull());
  });

  test('invalid_transition keeps its message after the refetch removes the cancel button', async () => {
    const list = [makeBooking()];
    const backend = newBackend();
    const { cancelBooking, myBookings } = stubBookings(backend, list);
    // The business cancelled it meanwhile: the rejection arrives, and the refetch then shows the new status.
    cancelBooking.mockImplementationOnce(async () => { list[0].status = 'cancelled_by_business'; throw new AppError('invalid_transition'); });
    setMockParams({ id: 'bk-1' });
    await renderWithProviders(<BookingDetail />, { backend, signedIn: true });
    await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.cancel }));
    const before = myBookings.mock.calls.length;
    await press(ar.bookings.cancelConfirm);
    expect(await screen.findByText(ar.errors.invalid_transition)).toBeTruthy();
    await waitFor(() => expect(screen.getByText(ar.bookings.status.cancelled_by_business)).toBeTruthy());
    expect(screen.queryByRole('button', { name: ar.bookings.cancel })).toBeNull();
    expect(screen.getByText(ar.errors.invalid_transition)).toBeTruthy();
    expect(screen.queryByText(ar.bookings.cancelTitle)).toBeNull();
    expect(myBookings.mock.calls.length).toBeGreaterThan(before);
  });

  test('too_late keeps its message after the refetch removes the cancel button', async () => {
    const list = [makeBooking({ start: riyadhAt(9), end: riyadhAt(10) })];
    const backend = newBackend();
    const { cancelBooking } = stubBookings(backend, list);
    // The screen's clock still says 08:59; the server says it started.
    cancelBooking.mockImplementationOnce(async () => { list[0].start = riyadhAt(8); throw new AppError('too_late'); });
    setMockParams({ id: 'bk-1' });
    await renderWithProviders(<BookingDetail />, { backend, signedIn: true, now: () => new Date(Date.parse(riyadhAt(9)) - 60_000) });
    await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.cancel }));
    await press(ar.bookings.cancelConfirm);
    expect(await screen.findByText(ar.errors.too_late)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: ar.bookings.cancel })).toBeNull());
    expect(screen.getByText(ar.errors.too_late)).toBeTruthy();
  });

  test('a dropped connection keeps the dialog open and can be retried', async () => {
    const { cancelBooking } = await open([makeBooking()]);
    cancelBooking.mockRejectedValueOnce(new AppError('network'));
    await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.cancel }));
    await press(ar.bookings.cancelConfirm);
    expect(await screen.findByText(ar.errors.network)).toBeTruthy();
    expect(screen.getByText(ar.bookings.cancelTitle)).toBeTruthy();
    await press(ar.bookings.cancelConfirm);
    expect(await screen.findByText(ar.bookings.status.cancelled_by_customer)).toBeTruthy();
    expect(cancelBooking).toHaveBeenCalledTimes(2);
  });
});

test('a booking for a pet names the pet, with its species and size when it is still one of my pets', async () => {
  const backend = newBackend();
  await backend.verifyCode('+966500000001', '123456');
  const [lulu] = await backend.listPets();
  stubBookings(backend, [makeBooking({ forSelf: false, personName: 'لولو', petId: lulu.id, price: 80 })]);
  setMockParams({ id: 'bk-1' });
  await renderWithProviders(<BookingDetail />, { backend, signedIn: true });
  const label = await screen.findByText(ar.bookings.pet);
  expect(screen.getByText('لولو')).toBeTruthy();
  expect(await screen.findByText('قطة · صغير')).toBeTruthy();
  expect(screen.queryByText(ar.bookings.person)).toBeNull();
  expect(label).toBeTruthy();
});

// Plan 34: the free-cancel deadline and a home visit's departure, as times.
const until = (when: string) => ar.bookings.freeCancelUntil.replace('{{when}}', when);
const leaves = (when: string) => ar.bookings.homeLeaves.replace('{{when}}', when);

test('before the deadline the page says when free cancellation ends (start 1 pm, 2 free hours: 11 am today)', async () => {
  await open([makeBooking()]);
  expect(await screen.findByText(until('اليوم ١١:٠٠ ص'))).toBeTruthy();
  expect(screen.queryByText(/ينطلق|يخرج/)).toBeNull();
});

test('after the deadline, with 0 free hours, for a site visit or once cancelled: no free-cancel line', async () => {
  for (const o of [{ start: riyadhAt(10) }, { cancelFreeHours: 0 }, { siteVisit: true }, { status: 'cancelled_by_customer' as const }]) {
    const r = await open([makeBooking(o)]);
    await screen.findByText('صالون الأناقة');
    expect(screen.queryByText(/الإلغاء المجاني حتى/)).toBeNull();
    r.unmount();
  }
});

test('a home visit counts the deadline from departure and says when the team member leaves', async () => {
  await open([makeBooking({ atHome: true, busyFrom: riyadhAt(12), start: riyadhAt(13) })]);
  expect(await screen.findByText(until('اليوم ١٠:٠٠ ص'))).toBeTruthy();
  expect(screen.getByText(leaves('اليوم ١٢:٠٠ م'))).toBeTruthy();
});

test('in English "today" has no capital inside the sentence', async () => {
  await open([makeBooking({ atHome: true, busyFrom: riyadhAt(12), start: riyadhAt(13) })], { lang: 'en' });
  expect(await screen.findByText('Free cancellation until today 10:00 AM')).toBeTruthy();
  expect(screen.getByText('The team member leaves for you today 12:00 PM')).toBeTruthy();
});

test('a home visit already on its way shows no departure line', async () => {
  await open([makeBooking({ atHome: true, busyFrom: riyadhAt(8), start: riyadhAt(10) })]);
  await screen.findByText(ar.bookings.homeOnTheWay);
  expect(screen.queryByText(/يخرج الموظف إليك (اليوم|غدًا)/)).toBeNull();
});

// Plan 48: the detail keeps fetching older past pages until the booking is found, the pages run out, or a page fails.
const oldRows = (n: number, extra: (i: number) => Partial<MyBooking> = () => ({})) => Array.from({ length: n }, (_, i) => {
  const start = new Date(Date.parse(TEST_NOW) - (i + 2) * 86_400_000).toISOString();
  return makeBooking({ id: `old-${i}`, start, end: start, businessNameAr: `مكان ${i}`, ...extra(i) });
});
const pastOffsets = (spy: jest.SpyInstance) => spy.mock.calls.filter((c) => c[0] === false).map((c) => c[1] ?? 0);

describe('an old booking (Plan 48)', () => {
  test('an ordinary booking on the third past page opens, each page fetched once', async () => {
    const { myBookings } = await open(oldRows(120), { id: 'old-110' });
    expect(await screen.findByText('مكان 110')).toBeTruthy();
    expect(pastOffsets(myBookings)).toEqual([0, 50, 100]);
  });

  test('a booking on no page reads not found, and nothing goes past the last page', async () => {
    const { myBookings } = await open(oldRows(70), { id: 'nope' });
    expect(await screen.findByText(ar.bookings.notFoundTitle)).toBeTruthy();
    expect(pastOffsets(myBookings)).toEqual([0, 50]);
  });

  test('a failed older page shows the error with a retry, not a loop', async () => {
    const backend = newBackend();
    const { myBookings } = stubBookings(backend, oldRows(70));
    const real = myBookings.getMockImplementation()!;
    let fail = true;
    myBookings.mockImplementation(async (up, off = 0) => {
      if (!up && off === 50 && fail) { fail = false; throw new AppError('network'); }
      return real(up, off);
    });
    setMockParams({ id: 'old-55' });
    await renderWithProviders(<BookingDetail />, { backend, signedIn: true });
    expect(await screen.findByText(ar.errors.network)).toBeTruthy();
    expect(pastOffsets(myBookings)).toEqual([0, 50]);
    await press(ar.common.retry);
    expect(await screen.findByText('مكان 55')).toBeTruthy();
    expect(pastOffsets(myBookings)).toEqual([0, 50, 50]);
  });

  test('a group across a page boundary shows every person', async () => {
    const list = oldRows(60, (i) => (i >= 48 && i <= 50 ? { groupId: 'gx', groupSize: 3, forSelf: false, personName: `شخص ${i}` } : {}));
    await open(list, { id: 'old-48' });
    expect(await screen.findByTestId('person-old-48')).toBeTruthy();
    expect(screen.getByTestId('person-old-49')).toBeTruthy();
    expect(screen.getByTestId('person-old-50')).toBeTruthy();
  });

  test('a booking in upcoming or on the first page fetches nothing more', async () => {
    const first = await open([...oldRows(120), makeBooking({ id: 'soon' })], { id: 'soon' });
    expect(await screen.findByText('صالون الأناقة')).toBeTruthy();
    expect(pastOffsets(first.myBookings)).toEqual([0]);
    first.unmount();
    const second = await open(oldRows(120), { id: 'old-3' });
    expect(await screen.findByText('مكان 3')).toBeTruthy();
    expect(pastOffsets(second.myBookings)).toEqual([0]);
  });
});

describe('one\'s own review', () => {
  const review = { id: 'rv1', rating: 5, body: 'تجربة رائعة', createdAt: '2026-11-21T10:00:00.000Z', reply: null, repliedAt: null, hidden: false };
  const past = () => makeBooking({ status: 'completed', start: riyadhAt(9, '2026-11-21'), end: riyadhAt(10, '2026-11-21') });

  test('shows on the booking, with its delete button', async () => {
    const backend = newBackend();
    stubBookings(backend, [past()]);
    jest.spyOn(backend, 'myReview').mockResolvedValue(review);
    setMockParams({ id: 'bk-1' });
    await renderWithProviders(<BookingDetail />, { backend, signedIn: true });
    expect(await screen.findByText(ar.reviews.mineTitle)).toBeTruthy();
    expect(screen.getByText('تجربة رائعة')).toBeTruthy();
    expect(screen.getByRole('button', { name: ar.reviews.deleteMine })).toBeTruthy();
  });

  test('is not there while the gate is off', async () => {
    const demo = newBackend();
    stubBookings(demo, [past()]);
    jest.spyOn(demo, 'myReview').mockResolvedValue(review);
    const backend = { ...demo, capabilities: { ...demo.capabilities, reviewReports: false } };
    setMockParams({ id: 'bk-1' });
    await renderWithProviders(<BookingDetail />, { backend, signedIn: true });
    expect(await screen.findByText('صالون الأناقة')).toBeTruthy();
    expect(screen.queryByText(ar.reviews.mineTitle)).toBeNull();
    expect(demo.myReview).not.toHaveBeenCalled();
  });
});
