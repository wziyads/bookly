import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import type { MyReview as Mine } from '@/data/types';
import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';
import { memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { MyReview } from './MyReview';
import { RateVisit } from './RateVisit';

const mine = (o: Partial<Mine> = {}): Mine => ({ id: 'rv1', rating: 4, body: 'خدمة جيدة', createdAt: '2026-11-20T10:00:00.000Z', reply: null, repliedAt: null, hidden: false, ...o });
const RECENT = '2026-11-20T10:00:00.000Z';
const OLD = '2026-09-01T10:00:00.000Z';
const setup = (review: Mine | null) => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  jest.spyOn(backend, 'myReview').mockResolvedValue(review);
  return backend;
};

test('the stars, the text and the business reply; delete asks first, then goes', async () => {
  const backend = setup(mine({ reply: 'شكرًا لك', repliedAt: RECENT }));
  const del = jest.spyOn(backend, 'deleteMyReview').mockResolvedValue();
  await renderWithProviders(<MyReview bookingId="b1" endsAt={RECENT} />, { backend, signedIn: true });
  expect(await screen.findByText(ar.reviews.mineTitle)).toBeTruthy();
  expect(screen.getByText('خدمة جيدة')).toBeTruthy();
  expect(screen.getByText('شكرًا لك')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.deleteMine }));
  expect(del).not.toHaveBeenCalled();
  expect(await screen.findByText(ar.reviews.deleteTitle)).toBeTruthy();
  expect(screen.getByText(ar.reviews.deleteBody)).toBeTruthy();
  // Within the 30 days the dialog says a new review can be written.
  expect(screen.getByText(ar.reviews.deleteBodyRetry)).toBeTruthy();
  await fireEvent.press(within(screen.getByTestId('confirm-dialog-keyboard')).getByRole('button', { name: ar.reviews.deleteMine }));
  await waitFor(() => expect(del).toHaveBeenCalledWith('rv1'));
});

test('keeping it closes the dialog and deletes nothing', async () => {
  const backend = setup(mine());
  const del = jest.spyOn(backend, 'deleteMyReview');
  await renderWithProviders(<MyReview bookingId="b1" endsAt={RECENT} />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.reviews.deleteMine }));
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.deleteKeep }));
  await waitFor(() => expect(screen.queryByText(ar.reviews.deleteTitle)).toBeNull());
  expect(del).not.toHaveBeenCalled();
});

test('a visit older than 30 days gets no promise of a new review', async () => {
  await renderWithProviders(<MyReview bookingId="b1" endsAt={OLD} />, { backend: setup(mine()), signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.reviews.deleteMine }));
  expect(await screen.findByText(ar.reviews.deleteBody)).toBeTruthy();
  expect(screen.queryByText(ar.reviews.deleteBodyRetry)).toBeNull();
});

test('a review the admins hid shows the hidden line and no delete button', async () => {
  await renderWithProviders(<MyReview bookingId="b1" endsAt={RECENT} />, { backend: setup(mine({ hidden: true })), signedIn: true });
  expect(await screen.findByText(ar.reviews.hiddenMine)).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.reviews.deleteMine })).toBeNull();
});

test("the business's reply can be reported; without one, or on a hidden review, there is nothing to report", async () => {
  const backend = setup(mine({ reply: 'رد جارح', repliedAt: RECENT }));
  const report = jest.spyOn(backend, 'reportReview').mockResolvedValue();
  const view = await renderWithProviders(<MyReview bookingId="b1" endsAt={RECENT} />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.reviews.reportReply }));
  expect(await screen.findByText(ar.reviews.reportReplyTitle)).toBeTruthy();
  await fireEvent.press(screen.getByRole('radio', { name: ar.reviews.reason.offensive }));
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.reportSend }));
  await waitFor(() => expect(report).toHaveBeenCalledWith('rv1', 'offensive'));
  expect(await screen.findByText(ar.reviews.reportSent)).toBeTruthy();
  await view.unmount();
  for (const other of [mine(), mine({ reply: 'رد', repliedAt: RECENT, hidden: true })]) {
    const v = await renderWithProviders(<MyReview bookingId="b1" endsAt={RECENT} />, { backend: setup(other), signedIn: true });
    await screen.findByText(ar.reviews.mineTitle);
    expect(screen.queryByRole('button', { name: ar.reviews.reportReply })).toBeNull();
    await v.unmount();
  }
});

test('no review of this visit: nothing shown', async () => {
  const backend = setup(null);
  await renderWithProviders(<MyReview bookingId="b1" endsAt={RECENT} />, { backend, signedIn: true });
  await waitFor(() => expect(backend.myReview).toHaveBeenCalled());
  expect(screen.queryByText(ar.reviews.mineTitle)).toBeNull();
});

test('after deleting, the rating form shows again when the visit can still be rated', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  let current: Mine | null = mine();
  let canRate = false;
  jest.spyOn(backend, 'myReview').mockImplementation(async () => current);
  jest.spyOn(backend, 'reviewableBookings').mockImplementation(async () => (canRate ? ['b1'] : []));
  jest.spyOn(backend, 'deleteMyReview').mockImplementation(async () => { current = null; canRate = true; });
  await renderWithProviders(<><MyReview bookingId="b1" endsAt={RECENT} /><RateVisit bookingId="b1" /></>, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.reviews.deleteMine }));
  await fireEvent.press(within(screen.getByTestId('confirm-dialog-keyboard')).getByRole('button', { name: ar.reviews.deleteMine }));
  expect(await screen.findByText(ar.reviews.rateTitle)).toBeTruthy();
  expect(screen.queryByText(ar.reviews.mineTitle)).toBeNull();
});

test('in English', async () => {
  await renderWithProviders(<MyReview bookingId="b1" endsAt={RECENT} />, { backend: setup(mine()), signedIn: true, lang: 'en' });
  expect(await screen.findByText(en.reviews.mineTitle)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: en.reviews.deleteMine }));
  expect(await screen.findByText(en.reviews.deleteTitle)).toBeTruthy();
});

test('with the gate off nothing shows and the server is not asked', async () => {
  const demo = setup(mine());
  const backend = { ...demo, capabilities: { ...demo.capabilities, reviewReports: false } };
  await renderWithProviders(<><MyReview bookingId="b1" endsAt={RECENT} /><RateVisit bookingId="b1" /></>, { backend, signedIn: true });
  await waitFor(() => expect(screen.queryByText(ar.reviews.mineTitle)).toBeNull());
  expect(demo.myReview).not.toHaveBeenCalled();
});

describe('the rule under the rating form', () => {
  const rateable = (gate: boolean) => {
    const demo = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
    jest.spyOn(demo, 'reviewableBookings').mockResolvedValue(['b1']);
    return gate ? demo : { ...demo, capabilities: { ...demo.capabilities, reviewReports: false } };
  };
  test('shows while the gate is on', async () => {
    await renderWithProviders(<RateVisit bookingId="b1" />, { backend: rateable(true), signedIn: true });
    expect(await screen.findByText(ar.reviews.rule)).toBeTruthy();
  });
  test('is not there while the gate is off', async () => {
    await renderWithProviders(<RateVisit bookingId="b1" />, { backend: rateable(false), signedIn: true });
    expect(await screen.findByText(ar.reviews.rateTitle)).toBeTruthy();
    expect(screen.queryByText(ar.reviews.rule)).toBeNull();
  });
});
