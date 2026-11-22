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
