import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { dualDate } from '@/lib/dates';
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
    createdAt: '2026-11-20T10:00:00.000Z', reply: null, hidden: false, serviceNameAr: '', serviceNameEn: '', reports: 0, reasons: [], authorBlocked: false });
  jest.spyOn(backend.admin, 'listReviews').mockImplementation(async (_hidden, offset = 0) =>
    (offset === 0 ? Array.from({ length: 50 }, (_, i) => row(i)) : [row(99)]));
  await renderWithProviders(<AdminReviews />, { backend, signedIn: true });
  await screen.findByText('تقييم 0');
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.more }));
  expect(await screen.findByText('تقييم 99')).toBeTruthy();
});

describe('review rows', () => {
  const row = (over: object) => ({ id: 'r1', businessId: 'b', businessNameAr: 'منشأة', businessNameEn: '', rating: 4, body: 'رائع', author: 'سارة',
    createdAt: '2026-11-20T10:00:00.000Z', reply: null, hidden: false, serviceNameAr: '', serviceNameEn: '', reports: 0, reasons: [], authorBlocked: false, ...over });
  const show = async (r: object) => {
    const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
    jest.spyOn(backend.admin, 'listReviews').mockResolvedValue([row(r)]);
    await renderWithProviders(<AdminReviews />, { backend, signedIn: true });
    await screen.findByText('رائع');
  };

  test('the business reply shows under its label', async () => {
    await show({ reply: 'شكرًا' });
    expect(screen.getByText(ar.reviews.reply)).toBeTruthy();
    expect(screen.getByText('شكرًا')).toBeTruthy();
  });

  test('the service name shows under the business name, in the language of the app', async () => {
    await show({ serviceNameAr: 'قص شعر', serviceNameEn: 'Haircut' });
    expect(screen.getByText('قص شعر')).toBeTruthy();
  });

  test('an empty service name shows nothing', async () => {
    await show({ serviceNameAr: '', serviceNameEn: '' });
    expect(screen.queryByTestId('review-service')).toBeNull();
  });

  test('no reply shows neither', async () => {
    await show({});
    expect(screen.queryByText(ar.reviews.reply)).toBeNull();
  });

  test('the review date shows', async () => {
    await show({});
    expect(screen.getByText(dualDate('2026-11-20', 'ar', true))).toBeTruthy();
  });
});

test('the demo admin list names each review\'s service', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  await renderWithProviders(<AdminReviews />, { backend, signedIn: true });
  expect(await screen.findByText('قصة ممتازة وتعامل راقٍ، والمكان نظيف.')).toBeTruthy();
  expect(screen.getByText('قص شعر')).toBeTruthy();
});
