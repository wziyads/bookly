import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { ar } from '@/i18n/ar';
import { DEMO_USER, renderInBusiness } from '@/test/biz';
import { mockRouter, renderWithProviders } from '@/test/render';

import { BizGate, bizTabs, useBiz } from './BizGate';
import { More } from './More';
import { StatusBanner } from './StatusBanner';

function Who() {
  const { business, isOwner } = useBiz();
  return <Text>{`${business.nameAr}|${isOwner ? 'owner' : 'staff'}`}</Text>;
}

test('the gate gives the current business and role to its children', async () => {
  await renderInBusiness(<BizGate><Who /></BizGate>);
  expect(await screen.findByText('صالون التجربة|owner')).toBeTruthy();
});

test('in customer mode the gate sends the user home', async () => {
  await renderWithProviders(<BizGate><Who /></BizGate>, { signedIn: true });
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
});

test('a remembered business the user no longer has returns to customer mode', async () => {
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId: 'gone' }));
  await renderWithProviders(<BizGate><Who /></BizGate>, { signedIn: true });
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
  await waitFor(async () => expect(await AsyncStorage.getItem('mode')).toBeNull());
  expect(screen.queryByText(/\|owner/)).toBeNull();
});

test('owners see four tabs, staff see the calendar and More only', () => {
  expect(bizTabs(true)).toEqual(['calendar', 'clients', 'manage', 'more']);
  expect(bizTabs(false)).toEqual(['calendar', 'more']);
});

test('the banner explains pending and unlisted businesses, and is absent once approved', async () => {
  const first = await renderWithProviders(<StatusBanner status="pending" />);
  expect(screen.getByText(ar.biz.pending)).toBeTruthy();
  await first.rerender(<StatusBanner status="approved" />);
  expect(screen.queryByText(ar.biz.pending)).toBeNull();
  await first.rerender(<StatusBanner status="suspended" />);
  expect(screen.getByText(ar.biz.suspended)).toBeTruthy();
});

test('More switches back to customer mode', async () => {
  await renderInBusiness(<BizGate><More /></BizGate>);
  await fireEvent.press(await screen.findByRole('button', { name: ar.biz.toCustomer }));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
  expect(await AsyncStorage.getItem('mode')).toBeNull();
});

test('More opens the business reviews', async () => {
  await renderInBusiness(<BizGate><More /></BizGate>);
  await fireEvent.press(await screen.findByRole('button', { name: ar.reviews.title }));
  expect(mockRouter.push).toHaveBeenCalledWith('/biz/reviews');
});
