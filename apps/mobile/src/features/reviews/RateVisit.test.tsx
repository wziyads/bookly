import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { RateVisit } from './RateVisit';

const star = (n: string) => ar.reviews.starOf.replace('{{n}}', n);
const backendWith = (reviewable: string[]) => {
  const b = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  jest.spyOn(b, 'reviewableBookings').mockResolvedValue(reviewable);
  return b;
};

test('a visit that can be rated: pick stars, write, send, thanks', async () => {
  const backend = backendWith(['b1']);
  const submit = jest.spyOn(backend, 'submitReview').mockResolvedValue();
  await renderWithProviders(<RateVisit bookingId="b1" />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.reviews.send }));
  expect(await screen.findByText(ar.reviews.pickStars)).toBeTruthy();
  expect(submit).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: star('٤') }));
  expect(screen.getByRole('button', { name: star('٤') }).props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
  await fireEvent.changeText(screen.getByLabelText(ar.reviews.comment), 'خدمة ممتازة');
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.send }));
  await waitFor(() => expect(submit).toHaveBeenCalledWith('b1', 4, 'خدمة ممتازة'));
  expect(await screen.findByText(ar.reviews.thanks)).toBeTruthy();
});

test('nothing to rate: nothing shown', async () => {
  await renderWithProviders(<RateVisit bookingId="b1" />, { backend: backendWith([]), signedIn: true });
  await waitFor(() => expect(screen.queryByText(ar.reviews.rateTitle)).toBeNull());
});
