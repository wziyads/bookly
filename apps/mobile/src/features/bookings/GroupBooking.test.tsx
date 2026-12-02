import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import type { MyBooking } from '@/data/types';
import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { makeBooking, riyadhAt, stubBookings } from '@/test/bookings';
import { memoryStorage, mockRouter, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

import { BookingDetail } from './BookingDetail';
import { MyBookings } from './MyBookings';
import { separateNumbers } from '@/lib/separator';

const newBackend = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
const group = (o: Partial<MyBooking> = {}) => makeBooking({ groupId: 'g1', groupSize: 3, groupArrangement: 'sequence', businessNameAr: 'لمسة عروس', ...o });
/** A group of three one after another from 13:00 today, and a single booking at 18:00. */
const rows = () => [
  group({ id: 'g-1', serviceNameAr: 'مكياج عروس', personName: 'تجربة', forSelf: true, staffName: 'ريم الشمري', start: riyadhAt(13), end: riyadhAt(16), price: 1500 }),
  group({ id: 'g-2', serviceNameAr: 'مكياج سهرة', personName: 'نورة', forSelf: false, staffName: 'لمى العنزي', start: riyadhAt(16), end: riyadhAt(17), price: 400 }),
  group({ id: 'g-3', serviceNameAr: 'مكياج سهرة', personName: 'هيا', forSelf: false, staffName: 'لمى العنزي', start: riyadhAt(17), end: riyadhAt(18), price: 400 }),
  makeBooking({ id: 'single', start: riyadhAt(18), end: riyadhAt(19) }),
];
const GROUP_OF_3 = separateNumbers(ar.bookings.groupOf.replace('{{people}}', '٣ أشخاص'), 'ar');
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

test('My Bookings shows a group as one card, and it opens the group', async () => {
  const backend = newBackend();
  stubBookings(backend, rows());
  await renderWithProviders(<MyBookings />, { backend, signedIn: true });
  const list = await screen.findByTestId('bookings-list');
  expect(await within(list).findByText(GROUP_OF_3)).toBeTruthy();
  expect(within(list).getAllByText('لمسة عروس')).toHaveLength(1);
  expect(within(list).getByText('صالون الأناقة')).toBeTruthy();
  // One card for the group, from its first start to its last end.
  expect(within(list).getByText('١:٠٠ م – ٦:٠٠ م')).toBeTruthy();
  await fireEvent.press(within(list).getByText(GROUP_OF_3));
  expect(mockRouter.push).toHaveBeenCalledWith('/booking/g-1');
});

// Plan 31: the lists split by each row's end; a group is one unit, upcoming while anyone in it is still to come.
test('a group with one person done and one still to come is one card in Upcoming, and not in Past', async () => {
  const backend = newBackend();
  const OF_2 = separateNumbers(ar.bookings.groupOf.replace('{{people}}', 'شخصان'), 'ar');
  stubBookings(backend, [
    group({ id: 'g-1', groupSize: 2, start: riyadhAt(7), end: riyadhAt(8) }), // ended before now (09:00)
    group({ id: 'g-2', groupSize: 2, forSelf: false, personName: 'نورة', start: riyadhAt(10), end: riyadhAt(11) }),
    // A group whose people are all done stays in Past.
    group({ id: 'o-1', groupId: 'g-old', groupSize: 2, businessNameAr: 'مضى', status: 'completed', start: riyadhAt(10, '2026-11-15'), end: riyadhAt(11, '2026-11-15') }),
    group({ id: 'o-2', groupId: 'g-old', groupSize: 2, businessNameAr: 'مضى', status: 'completed', start: riyadhAt(11, '2026-11-15'), end: riyadhAt(12, '2026-11-15') }),
  ]);
  await renderWithProviders(<MyBookings />, { backend, signedIn: true });
  const list = await screen.findByTestId('bookings-list');
  expect(await within(list).findByText('لمسة عروس')).toBeTruthy();
  expect(within(list).getAllByText(OF_2)).toHaveLength(1);
  expect(within(list).getByText('٧:٠٠ ص – ١١:٠٠ ص')).toBeTruthy(); // from the first person's start to the last one's end
  // Someone is still to come: confirmed, not «time passed».
  expect(within(list).getByText(ar.bookings.status.confirmed)).toBeTruthy();
  expect(within(list).queryByText(ar.bookings.timePassed)).toBeNull();
  expect(within(list).queryByText('مضى')).toBeNull();

  await fireEvent.press(screen.getByRole('radio', { name: ar.bookings.past }));
  expect(await within(screen.getByTestId('bookings-list')).findByText('مضى')).toBeTruthy();
  expect(within(screen.getByTestId('bookings-list')).queryByText('لمسة عروس')).toBeNull();
  expect(within(screen.getByTestId('bookings-list')).getAllByText(OF_2)).toHaveLength(1);
});

const partEnded = () => [
  group({ id: 'g-1', groupSize: 2, start: riyadhAt(7), end: riyadhAt(8) }),
  group({ id: 'g-2', groupSize: 2, forSelf: false, personName: 'نورة', start: riyadhAt(10), end: riyadhAt(11) }),
];

test('each list waits for the other, so a group never shows in one and then jumps to the other', async () => {
  const backend = newBackend();
  const { myBookings } = stubBookings(backend, partEnded());
  const real = myBookings.getMockImplementation()!;
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  myBookings.mockImplementation(async (upcoming) => {
    if (!upcoming) await held;
    return real(upcoming);
  });
  await renderWithProviders(<MyBookings />, { backend, signedIn: true });
  await waitFor(() => expect(myBookings).toHaveBeenCalledWith(false, 0));
  expect(screen.queryByTestId('bookings-list')).toBeNull();
  await act(async () => { release(); });
  const list = await screen.findByTestId('bookings-list');
  expect(within(list).getByText('٧:٠٠ ص – ١١:٠٠ ص')).toBeTruthy();
});

test('when the other list fails, a list still shows what it has', async () => {
  const backend = newBackend();
  const { myBookings } = stubBookings(backend, partEnded());
  const real = myBookings.getMockImplementation()!;
  myBookings.mockImplementation(async (upcoming) => (upcoming ? real(upcoming) : Promise.reject(new AppError('network'))));
  await renderWithProviders(<MyBookings />, { backend, signedIn: true });
  const list = await screen.findByTestId('bookings-list');
  expect(await within(list).findByText('١٠:٠٠ ص – ١١:٠٠ ص')).toBeTruthy();
});

test('a group whose first person is done but whose last is still to come is confirmed in its detail too', async () => {
  const backend = newBackend();
  stubBookings(backend, [
    group({ id: 'g-1', groupSize: 2, start: riyadhAt(7), end: riyadhAt(8) }),
    group({ id: 'g-2', groupSize: 2, forSelf: false, personName: 'نورة', start: riyadhAt(10), end: riyadhAt(11) }),
  ]);
  setMockParams({ id: 'g-2' });
  await renderWithProviders(<BookingDetail />, { backend, signedIn: true });
  expect(await screen.findByText(ar.bookings.groupDetailTitle)).toBeTruthy();
  expect(screen.getAllByText(ar.bookings.status.confirmed).length).toBeGreaterThan(0);
  expect(screen.queryByText(ar.bookings.timePassed)).toBeNull();
});

test('the group detail lists each person with their service, staff and time, and the total', async () => {
  const backend = newBackend();
  stubBookings(backend, rows());
  setMockParams({ id: 'g-2' });
  await renderWithProviders(<BookingDetail />, { backend, signedIn: true });
  expect(await screen.findByText(ar.bookings.groupDetailTitle)).toBeTruthy();
  expect(screen.getByText(GROUP_OF_3)).toBeTruthy();
  expect(screen.getByText(ar.group.sequence)).toBeTruthy();
  for (const id of ['g-1', 'g-2', 'g-3']) expect(screen.getByTestId(`person-${id}`)).toBeTruthy();
  const second = screen.getByTestId('person-g-2');
  expect(within(second).getByText('نورة')).toBeTruthy();
  expect(within(second).getByText('مكياج سهرة')).toBeTruthy();
  expect(within(second).getByText('لمى العنزي')).toBeTruthy();
  expect(within(second).getByText('٤:٠٠ م – ٥:٠٠ م')).toBeTruthy();
  expect(within(screen.getByTestId('person-g-1')).getByText(ar.bookings.you)).toBeTruthy();
  expect(screen.getByText('٢٬٣٠٠ ر.س')).toBeTruthy();
});

test('cancelling says it cancels the whole group, warns from the first start, and cancels once', async () => {
  const backend = newBackend();
  const list = rows();
  const { cancelBooking } = stubBookings(backend, list);
  // The free window is 2 hours; the group's first person starts at 13:00 (now is 09:00), so no warning…
  setMockParams({ id: 'g-3' });
  await renderWithProviders(<BookingDetail />, { backend, signedIn: true });
  await screen.findByText(ar.bookings.groupCancel);
  await press(ar.bookings.groupCancel);
  expect(screen.getByText(ar.bookings.groupCancelTitle)).toBeTruthy();
  expect(screen.getByText(ar.bookings.groupCancelBody.replace('{{people}}', '٣ أشخاص'))).toBeTruthy();
  expect(screen.queryByText(/إلغاء متأخر/)).toBeNull();
  await press(ar.bookings.groupCancelConfirm);
  await waitFor(() => expect(cancelBooking).toHaveBeenCalledTimes(1));
  expect(cancelBooking).toHaveBeenCalledWith('g-1');
});

test('the late warning counts from the group\'s first start', async () => {
  const backend = newBackend();
  stubBookings(backend, [
    group({ id: 'g-1', start: riyadhAt(10), end: riyadhAt(11), groupSize: 2 }),
    group({ id: 'g-2', forSelf: false, personName: 'نورة', start: riyadhAt(11), end: riyadhAt(12), groupSize: 2 }),
  ]);
  setMockParams({ id: 'g-2' });
  await renderWithProviders(<BookingDetail />, { backend, signedIn: true });
  await screen.findByText(ar.bookings.groupCancel);
  await press(ar.bookings.groupCancel);
  expect(screen.getByText(ar.bookings.lateCancelWarning.replace('{{hours}}', 'ساعتين'))).toBeTruthy();
});

// Plan 34: the group's free-cancel deadline counts from its first start (1 pm, 2 free hours: 11 am).
test('a group page says when free cancellation ends', async () => {
  const backend = newBackend();
  stubBookings(backend, rows());
  setMockParams({ id: 'g-1' });
  await renderWithProviders(<BookingDetail />, { backend, signedIn: true });
  expect(await screen.findByText(ar.bookings.freeCancelUntil.replace('{{when}}', 'اليوم ١١:٠٠ ص'))).toBeTruthy();
});
