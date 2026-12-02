import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { categoryPalette } from '@/lib/categoryLook';
import { AppError } from '@/lib/errors';
import { qk } from '@/state/queries';
import { makeBooking, riyadhAt, stubBookings } from '@/test/bookings';
import { memoryStorage, mockRouter, renderWithProviders, TEST_NOW } from '@/test/render';
import { colors } from '@/theme/tokens';

import { MyBookings } from './MyBookings';


test('signed out shows the sign-in prompt, which leads to sign-in', async () => {
  await renderWithProviders(<MyBookings />);
  expect(await screen.findByText(ar.bookings.signInPrompt)).toBeTruthy();
  await fireEvent.press(screen.getByText(ar.bookings.signIn));
  expect(mockRouter.push).toHaveBeenCalledWith('/(auth)/sign-in?returnTo=%2Fbookings');
});

test('a customer who still needs a profile gets the prompt, not a blank screen', async () => {
  await renderWithProviders(<MyBookings />, { signedIn: true, profile: { fullName: '', gender: null, consentedAt: null } });
  expect(await screen.findByText(ar.bookings.signInPrompt)).toBeTruthy();
  await fireEvent.press(screen.getByText(ar.bookings.signIn));
  expect(mockRouter.push).toHaveBeenCalledWith('/(auth)/onboarding?returnTo=%2Fbookings');
});

test('a ready customer does not see the prompt', async () => {
  await renderWithProviders(<MyBookings />, { signedIn: true });
  expect(await screen.findByText(ar.bookings.title)).toBeTruthy();
  expect(screen.queryByText(ar.bookings.signInPrompt)).toBeNull();
});

const newBackend = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });

test('signed out, my bookings is never requested', async () => {
  const backend = newBackend();
  const { myBookings } = stubBookings(backend, []);
  await renderWithProviders(<MyBookings />, { backend });
  expect(await screen.findByText(ar.bookings.signInPrompt)).toBeTruthy();
  expect(myBookings).not.toHaveBeenCalled();
});

test('each card\'s date tile takes its booking\'s category color (Plan 21)', async () => {
  const backend = newBackend();
  stubBookings(backend, [makeBooking({ id: 'bk-1', categorySlug: 'spa' }), makeBooking({ id: 'bk-2', start: riyadhAt(16), end: riyadhAt(17), categorySlug: null })]);
  await renderWithProviders(<MyBookings />, { backend, signedIn: true });
  await screen.findAllByText('صالون الأناقة');
  const backgrounds = screen.getAllByTestId('day-tile').map((v) => StyleSheet.flatten(v.props.style).backgroundColor);
  expect(backgrounds).toEqual([categoryPalette('spa', false).bg, colors.light.tileBarber]);
});

test('a home visit row says it is at your home', async () => {
  const backend = newBackend();
  stubBookings(backend, [makeBooking({ id: 'bk-1' }), makeBooking({ id: 'bk-2', start: riyadhAt(16), end: riyadhAt(17), atHome: true, travelFee: 25, homeAddress: 'حي الريان' })]);
  await renderWithProviders(<MyBookings />, { backend, signedIn: true });
  await screen.findAllByText('صالون الأناقة');
  expect(screen.getAllByText(ar.bookings.atHome)).toHaveLength(1);
});

test('a row shows business, service, guest, both calendars, the time range and the status', async () => {
  const backend = newBackend();
  stubBookings(backend, [makeBooking({ forSelf: false, personName: 'سارة' })]);
  await renderWithProviders(<MyBookings />, { backend, signedIn: true });
  expect(await screen.findByText('صالون الأناقة')).toBeTruthy();
  expect(screen.getByText('قص شعر')).toBeTruthy();
  expect(screen.getByText('لـ سارة')).toBeTruthy();
  expect(screen.getByText('١٢ جمادى الآخرة ١٤٤٨ هـ، ٢٢ نوفمبر ٢٠٢٦')).toBeTruthy();
  expect(screen.getByText('١:٠٠ م – ٢:٠٠ م')).toBeTruthy();
  expect(screen.getByText(ar.bookings.status.confirmed)).toBeTruthy();
});

test('a booking for myself does not say who it is for', async () => {
  const backend = newBackend();
  stubBookings(backend, [makeBooking()]);
  await renderWithProviders(<MyBookings />, { backend, signedIn: true });
  await screen.findByText('صالون الأناقة');
  expect(screen.queryByText(/^لـ /)).toBeNull();
});

test('English shows English names', async () => {
  const backend = newBackend();
  stubBookings(backend, [makeBooking()]);
  await renderWithProviders(<MyBookings />, { backend, signedIn: true, lang: 'en' });
  expect(await screen.findByText('Elegance Salon')).toBeTruthy();
  expect(screen.getByText('Haircut')).toBeTruthy();
});

test('upcoming soonest first, past newest first', async () => {
  const backend = newBackend();
  stubBookings(backend, [
    makeBooking({ id: 'late', businessNameAr: 'متأخر', start: riyadhAt(18), end: riyadhAt(19) }),
    makeBooking({ id: 'soon', businessNameAr: 'قريب', start: riyadhAt(12), end: riyadhAt(13) }),
    makeBooking({ id: 'old1', businessNameAr: 'قديم١', status: 'completed', start: riyadhAt(10, '2026-11-10'), end: riyadhAt(11, '2026-11-10') }),
    makeBooking({ id: 'old2', businessNameAr: 'قديم٢', status: 'completed', start: riyadhAt(10, '2026-11-15'), end: riyadhAt(11, '2026-11-15') }),
  ]);
  await renderWithProviders(<MyBookings />, { backend, signedIn: true });
  await screen.findByText('قريب');
  const order = () => screen.getAllByText(/^(قريب|متأخر|قديم.)$/).map((n) => n.props.children);
  expect(order()).toEqual(['قريب', 'متأخر']);
  await fireEvent.press(screen.getByRole('radio', { name: ar.bookings.past }));
  await screen.findByText('قديم٢');
  expect(order()).toEqual(['قديم٢', 'قديم١']);
});

test('each list has an empty state', async () => {
  const backend = newBackend();
  stubBookings(backend, []);
  await renderWithProviders(<MyBookings />, { backend, signedIn: true });
  expect(await screen.findByText(ar.bookings.emptyUpcomingTitle)).toBeTruthy();
  await fireEvent.press(screen.getByRole('radio', { name: ar.bookings.past }));
  expect(await screen.findByText(ar.bookings.emptyPastTitle)).toBeTruthy();
});

test('a failed load offers a retry', async () => {
  const backend = newBackend();
  const { myBookings } = stubBookings(backend, [makeBooking()]);
  myBookings.mockRejectedValueOnce(new AppError('network'));
  await renderWithProviders(<MyBookings />, { backend, signedIn: true });
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.common.retry }));
  expect(await screen.findByText('صالون الأناقة')).toBeTruthy();
});

test('pressing a row opens the booking', async () => {
  const backend = newBackend();
  stubBookings(backend, [makeBooking()]);
  await renderWithProviders(<MyBookings />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByText('صالون الأناقة'));
  expect(mockRouter.push).toHaveBeenCalledWith('/booking/bk-1');
});

test('a cancelled booking moves from upcoming to past with the cancelled badge', async () => {
  const backend = newBackend();
  stubBookings(backend, [makeBooking()]);
  const { queryClient } = await renderWithProviders(<MyBookings />, { backend, signedIn: true });
  expect(await screen.findByText('صالون الأناقة')).toBeTruthy();
  await act(async () => {
    await backend.cancelBooking('bk-1');
    await queryClient.invalidateQueries({ queryKey: qk.myBookings });
  });
  expect(await screen.findByText(ar.bookings.emptyUpcomingTitle)).toBeTruthy();
  await fireEvent.press(screen.getByRole('radio', { name: ar.bookings.past }));
  expect(await screen.findByText('صالون الأناقة')).toBeTruthy();
  expect(screen.getByText(ar.bookings.status.cancelled_by_customer)).toBeTruthy();
});

test('a confirmed booking whose time has begun is in the past list as "time passed"', async () => {
  const backend = newBackend();
  stubBookings(backend, [makeBooking({ start: riyadhAt(8), end: riyadhAt(9) })]);
  await renderWithProviders(<MyBookings />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('radio', { name: ar.bookings.past }));
  expect(await screen.findByText(ar.bookings.timePassed)).toBeTruthy();
  expect(screen.queryByText(ar.bookings.status.confirmed)).toBeNull();
});

test('pull to refresh fetches both lists again', async () => {
  const backend = newBackend();
  const { myBookings } = stubBookings(backend, [makeBooking()]);
  await renderWithProviders(<MyBookings />, { backend, signedIn: true });
  await screen.findByText('صالون الأناقة');
  await waitFor(() => expect(myBookings).toHaveBeenCalledTimes(2));
  myBookings.mockClear();
  await act(async () => { screen.getByTestId('bookings-list').props.refreshControl.props.onRefresh(); });
  await waitFor(() => expect(myBookings.mock.calls.map((c) => c[0]).sort()).toEqual([false, true]));
});

describe('older bookings (Plan 41)', () => {
  const past = (n: number) => Array.from({ length: n }, (_, i) => {
    const start = new Date(Date.parse(TEST_NOW) - (i + 2) * 86_400_000).toISOString();
    return makeBooking({ id: `old-${i}`, start, end: start, businessNameAr: `مكان ${i}` });
  });
  const more = () => screen.queryByRole('button', { name: ar.bookings.more });
  const rows = () => screen.getByTestId('bookings-list').props.data as unknown[];
  const showPast = async () => fireEvent.press(await screen.findByRole('radio', { name: ar.bookings.past }));

  test('past offers older bookings; pressing the button loads the next page', async () => {
    const backend = newBackend();
    const { myBookings } = stubBookings(backend, past(60));
    await renderWithProviders(<MyBookings />, { backend, signedIn: true });
    await showPast();
    await waitFor(() => expect(rows()).toHaveLength(50));
    await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.more }));
    await waitFor(() => expect(rows()).toHaveLength(60));
    expect(myBookings).toHaveBeenCalledWith(false, 50);
    expect(more()).toBeNull();
  });

  test('with exactly 50 past bookings the button shows until the empty next page answers, then goes', async () => {
    const backend = newBackend();
    const { myBookings } = stubBookings(backend, past(50));
    await renderWithProviders(<MyBookings />, { backend, signedIn: true });
    await showPast();
    await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.more }));
    await waitFor(() => expect(myBookings).toHaveBeenCalledWith(false, 50));
    await waitFor(() => expect(more()).toBeNull());
    expect(rows()).toHaveLength(50);
  });

  test('a failed venue list never hides the ordinary past bookings or their button', async () => {
    const backend = newBackend();
    stubBookings(backend, past(60));
    jest.spyOn(backend, 'myVenueBookings').mockRejectedValue(new AppError('unknown'));
    await renderWithProviders(<MyBookings />, { backend, signedIn: true });
    await showPast();
    await waitFor(() => expect(rows()).toHaveLength(50));
    await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.more }));
    await waitFor(() => expect(rows()).toHaveLength(60));
  });

  test('a failed next page shows an error with a retry instead of the button', async () => {
    const backend = newBackend();
    const { myBookings } = stubBookings(backend, past(60));
    await renderWithProviders(<MyBookings />, { backend, signedIn: true });
    await showPast();
    await screen.findByRole('button', { name: ar.bookings.more });
    const impl = myBookings.getMockImplementation()!;
    myBookings.mockRejectedValueOnce(new AppError('network'));
    await fireEvent.press(screen.getByRole('button', { name: ar.bookings.more }));
    const retry = await screen.findByRole('button', { name: ar.common.retry });
    expect(more()).toBeNull();
    myBookings.mockImplementation(impl);
    await fireEvent.press(retry);
    await waitFor(() => expect(rows()).toHaveLength(60));
  });
});
