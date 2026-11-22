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
