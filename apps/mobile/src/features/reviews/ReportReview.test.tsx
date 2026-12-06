import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ids } from '@/data/demo/seed';
import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';
import { isolateOther } from '@/lib/bidi';
import { AppError } from '@/lib/errors';
import { memoryStorage, mockRouter, renderWithProviders, TEST_NOW } from '@/test/render';

import { ReviewsSection } from './ReviewsSection';

const fresh = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
const reportOf = (author: string) => ar.reviews.reportOf.replace('{{author}}', author);

test('a signed-in customer reports a review: four reasons, one to choose, then send; the button gives way to the sent line', async () => {
  const backend = fresh();
  const spy = jest.spyOn(backend, 'reportReview');
  await renderWithProviders(<ReviewsSection businessId={ids.barber} />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: reportOf('خالد') }));
  expect(await screen.findByText(ar.reviews.reportTitle)).toBeTruthy();
  for (const reason of Object.values(ar.reviews.reason)) expect(screen.getByRole('radio', { name: new RegExp(reason) })).toBeTruthy();
  // Nothing to send before a reason is chosen.
  expect(screen.getByRole('button', { name: ar.reviews.reportSend }).props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(screen.getByRole('radio', { name: new RegExp(ar.reviews.reason.false_info) }));
  // The choice is told by state and by a mark, not by colour alone.
  expect(screen.getByRole('radio', { name: new RegExp(ar.reviews.reason.false_info) }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByText('✓')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.reportSend }));
  await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.any(String), 'false_info'));
  expect(await screen.findByText(ar.reviews.reportSent)).toBeTruthy();
  expect(screen.queryByText(ar.reviews.reportTitle)).toBeNull();
  expect(screen.queryByRole('button', { name: reportOf('خالد') })).toBeNull();
  // The other reviews keep their button.
  expect(screen.getByRole('button', { name: reportOf('فهد') })).toBeTruthy();
});

test('cancelling the dialog sends nothing and forgets the choice', async () => {
  const backend = fresh();
  const spy = jest.spyOn(backend, 'reportReview');
  await renderWithProviders(<ReviewsSection businessId={ids.barber} />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: reportOf('خالد') }));
  await fireEvent.press(screen.getByRole('radio', { name: new RegExp(ar.reviews.reason.other) }));
  await fireEvent.press(screen.getByRole('button', { name: ar.records.cancel }));
  await waitFor(() => expect(screen.queryByText(ar.reviews.reportTitle)).toBeNull());
  expect(spy).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: reportOf('خالد') }));
  expect(screen.getByRole('button', { name: ar.reviews.reportSend }).props.accessibilityState.disabled).toBe(true);
});

test('a refusal shows in the dialog, which stays open to try again', async () => {
  const backend = fresh();
  jest.spyOn(backend, 'reportReview').mockRejectedValue(new AppError('too_many_reports'));
  await renderWithProviders(<ReviewsSection businessId={ids.barber} />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: reportOf('خالد') }));
  await fireEvent.press(screen.getByRole('radio', { name: new RegExp(ar.reviews.reason.offensive) }));
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.reportSend }));
  expect(await screen.findByText(ar.errors.too_many_reports)).toBeTruthy();
  expect(screen.getByText(ar.reviews.reportTitle)).toBeTruthy();
});

test('a signed-out customer goes to sign-in and comes back to the business', async () => {
  await renderWithProviders(<ReviewsSection businessId={ids.barber} />, { backend: fresh() });
  await fireEvent.press(await screen.findByRole('button', { name: reportOf('خالد') }));
  expect(mockRouter.push).toHaveBeenCalledWith(`/(auth)/sign-in?returnTo=${encodeURIComponent(`/business/${ids.barber}`)}`);
  expect(screen.queryByText(ar.reviews.reportTitle)).toBeNull();
});

test('in English', async () => {
  const backend = fresh();
  await renderWithProviders(<ReviewsSection businessId={ids.barber} />, { backend, signedIn: true, lang: 'en' });
  await fireEvent.press(await screen.findByRole('button', { name: en.reviews.reportOf.replace('{{author}}', isolateOther('خالد', 'en')) }));
  expect(await screen.findByText(en.reviews.reportTitle)).toBeTruthy();
  await fireEvent.press(screen.getByRole('radio', { name: new RegExp(en.reviews.reason.private_info) }));
  await fireEvent.press(screen.getByRole('button', { name: en.reviews.reportSend }));
  expect(await screen.findByText(en.reviews.reportSent)).toBeTruthy();
});

test('with the gate off the reviews show no report button', async () => {
  const demo = fresh();
  const backend = { ...demo, capabilities: { ...demo.capabilities, reviewReports: false } };
  await renderWithProviders(<ReviewsSection businessId={ids.barber} />, { backend, signedIn: true });
  expect(await screen.findByText('قصة ممتازة وتعامل راقٍ، والمكان نظيف.')).toBeTruthy();
  expect(screen.queryByText(ar.reviews.report)).toBeNull();
});
