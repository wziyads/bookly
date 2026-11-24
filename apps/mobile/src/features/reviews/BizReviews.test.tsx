import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { BizGate } from '@/features/biz/BizGate';
import { ar } from '@/i18n/ar';
import { DEMO_USER, demoOwner, renderInBusiness } from '@/test/biz';
import { renderWithProviders } from '@/test/render';

import { BizReviews } from './BizReviews';

test('the owner reads every review and posts a public reply', async () => {
  await renderInBusiness(<BizGate><BizReviews /></BizGate>);
  expect(await screen.findByText('تجربة رائعة، شكرًا لكم.')).toBeTruthy();
  const [field] = screen.getAllByLabelText(ar.reviews.replyPlaceholder);
  await fireEvent.changeText(field, 'شكرًا لك، ننتظرك');
  await fireEvent.press(screen.getAllByRole('button', { name: ar.reviews.replySend })[0]);
  expect(await screen.findByText('شكرًا لك، ننتظرك')).toBeTruthy();
  await waitFor(() => expect(screen.getAllByText(ar.reviews.reply).length).toBeGreaterThan(0));
});

test('an owner with many reviews reaches older ones with "show more"', async () => {
  const { backend, businessId } = await demoOwner();
  const row = (n: number) => ({ id: `r${n}`, rating: 5, body: `رأي ${n}`, author: 'سارة', serviceNameAr: '', serviceNameEn: '', createdAt: '2026-11-20T10:00:00.000Z',
    reply: null, repliedAt: null, hidden: false });
  jest.spyOn(backend.biz, 'reviews').mockImplementation(async (_id, offset = 0) => (offset === 0 ? Array.from({ length: 50 }, (_, i) => row(i)) : [row(99)]));
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  await renderWithProviders(<BizGate><BizReviews /></BizGate>, { backend });
  await screen.findByText('رأي 0');
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.more }));
  expect(await screen.findByText('رأي 99')).toBeTruthy();
});

test('a review with a reply starts the field with it and offers "update"; clearing it disables the button', async () => {
  const { backend, businessId } = await demoOwner();
  const row = (id: string, reply: string | null) => ({ id, rating: 5, body: `رأي ${id}`, author: 'سارة', serviceNameAr: '', serviceNameEn: '', createdAt: '2026-11-20T10:00:00.000Z',
    reply, repliedAt: reply ? '2026-11-21T10:00:00.000Z' : null, hidden: false });
  jest.spyOn(backend.biz, 'reviews').mockResolvedValue([row('a', 'شكرًا')]);
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  await renderWithProviders(<BizGate><BizReviews /></BizGate>, { backend });
  const field = await screen.findByLabelText(ar.reviews.replyPlaceholder);
  expect(field.props.value).toBe('شكرًا');
  const update = screen.getByRole('button', { name: ar.reviews.replyUpdate });
  expect(update.props.accessibilityState?.disabled).toBeFalsy();
  expect(screen.queryByRole('button', { name: ar.reviews.replySend })).toBeNull();
  await fireEvent.changeText(field, '  ');
  expect(screen.getByRole('button', { name: ar.reviews.replyUpdate }).props.accessibilityState?.disabled).toBe(true);
});

test('a review without a reply starts empty and offers "post"', async () => {
  const { backend, businessId } = await demoOwner();
  jest.spyOn(backend.biz, 'reviews').mockResolvedValue([{ id: 'b', rating: 4, body: 'جيد', author: 'سارة', serviceNameAr: '', serviceNameEn: '', createdAt: '2026-11-20T10:00:00.000Z',
    reply: null, repliedAt: null, hidden: false }]);
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  await renderWithProviders(<BizGate><BizReviews /></BizGate>, { backend });
  const field = await screen.findByLabelText(ar.reviews.replyPlaceholder);
  expect(field.props.value).toBe('');
  expect(screen.getByRole('button', { name: ar.reviews.replySend })).toBeTruthy();
});

test('after saving an edited reply the field keeps the saved text', async () => {
  const { backend, businessId } = await demoOwner();
  jest.spyOn(backend.biz, 'reviews').mockResolvedValue([{ id: 'c', rating: 5, body: 'ممتاز', author: 'سارة', serviceNameAr: '', serviceNameEn: '', createdAt: '2026-11-20T10:00:00.000Z',
    reply: 'شكرًا', repliedAt: '2026-11-21T10:00:00.000Z', hidden: false }]);
  const save = jest.spyOn(backend.biz, 'replyToReview').mockResolvedValue(undefined as never);
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  await renderWithProviders(<BizGate><BizReviews /></BizGate>, { backend });
  const field = await screen.findByLabelText(ar.reviews.replyPlaceholder);
  await fireEvent.changeText(field, 'شكرًا جزيلًا');
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.replyUpdate }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('c', 'شكرًا جزيلًا'));
  expect(screen.getByLabelText(ar.reviews.replyPlaceholder).props.value).toBe('شكرًا جزيلًا');
});
