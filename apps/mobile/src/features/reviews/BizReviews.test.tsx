import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { BizGate } from '@/features/biz/BizGate';
import { ar } from '@/i18n/ar';
import { renderInBusiness } from '@/test/biz';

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
