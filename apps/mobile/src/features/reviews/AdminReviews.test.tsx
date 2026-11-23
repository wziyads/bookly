import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { AdminReviews } from './AdminReviews';

test('an admin hides an abusive review and can show it again', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const spy = jest.spyOn(backend.admin, 'setReviewHidden');
  await renderWithProviders(<AdminReviews />, { backend, signedIn: true });
  expect(await screen.findByText('قصة ممتازة وتعامل راقٍ، والمكان نظيف.')).toBeTruthy();
  await fireEvent.press(screen.getAllByRole('button', { name: ar.reviews.hide })[0]);
  await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.any(String), true));
  expect(await screen.findByText(ar.reviews.hiddenTag)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.show }));
  await waitFor(() => expect(spy).toHaveBeenLastCalledWith(expect.any(String), false));
});

test('older reviews are reached with "show more"', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const row = (n: number) => ({ id: `r${n}`, businessId: 'b', businessNameAr: 'منشأة', businessNameEn: '', rating: 4, body: `تقييم ${n}`, author: 'سارة',
    createdAt: '2026-11-20T10:00:00.000Z', reply: null, hidden: false });
  jest.spyOn(backend.admin, 'listReviews').mockImplementation(async (_hidden, offset = 0) =>
    (offset === 0 ? Array.from({ length: 50 }, (_, i) => row(i)) : [row(99)]));
  await renderWithProviders(<AdminReviews />, { backend, signedIn: true });
  await screen.findByText('تقييم 0');
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.more }));
  expect(await screen.findByText('تقييم 99')).toBeTruthy();
});
