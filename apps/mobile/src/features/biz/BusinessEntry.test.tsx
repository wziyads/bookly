import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { joinList } from '@/lib/separator';
import { demoOwner } from '@/test/biz';
import { mockRouter, renderWithProviders } from '@/test/render';

import { BusinessEntry } from './BusinessEntry';

test('with no business, it offers registration', async () => {
  await renderWithProviders(<BusinessEntry />, { signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.biz.register }));
  expect(mockRouter.push).toHaveBeenCalledWith('/biz/register');
});

test('with one business, it switches to business mode and opens the calendar', async () => {
  const { backend, businessId } = await demoOwner();
  await renderWithProviders(<BusinessEntry />, { backend });
  expect(await screen.findByText('صالون التجربة')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.biz.open }));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/calendar'));
  expect(JSON.parse((await AsyncStorage.getItem('mode'))!).businessId).toBe(businessId);
});

test('with several businesses, each has its own button', async () => {
  const { backend } = await demoOwner();
  await backend.biz.registerBusiness({ nameAr: 'سبا الثاني', nameEn: '', categorySlug: 'spa', cityId: 'c', serves: 'women', crNumber: '2020123456', district: '', address: '', phone: '' });
  await renderWithProviders(<BusinessEntry />, { backend });
  expect(await screen.findByRole('button', { name: ar.biz.openNamed.replace('{{name}}', 'سبا الثاني') })).toBeTruthy();
  expect(screen.getByRole('button', { name: ar.biz.openNamed.replace('{{name}}', 'صالون التجربة') })).toBeTruthy();
});

test('signed out, nothing is shown', async () => {
  await renderWithProviders(<BusinessEntry />);
  expect(screen.queryByRole('button', { name: ar.biz.register })).toBeNull();
});

test('an owner whose only business is closed can open it, sees that it is closed, and can register a new one', async () => {
  const { backend, businessId } = await demoOwner();
  await backend.biz.closeBusiness(businessId);
  await renderWithProviders(<BusinessEntry />, { backend });
  expect(await screen.findByRole('button', { name: ar.biz.open })).toBeTruthy();
  expect(screen.getByText(joinList([ar.biz.roleOwner, ar.admin.tabs.closed], 'ar'))).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.biz.register }));
  expect(mockRouter.push).toHaveBeenCalledWith('/biz/register');
});

test('an owner of an open business is not offered another registration, also with a closed one', async () => {
  const { backend, businessId } = await demoOwner();
  await backend.biz.closeBusiness(businessId);
  await backend.biz.registerBusiness({ nameAr: 'سبا الثاني', nameEn: '', categorySlug: 'spa', cityId: 'c', serves: 'women', crNumber: '2020123456', district: '', address: '', phone: '' });
  await renderWithProviders(<BusinessEntry />, { backend });
  expect(await screen.findByRole('button', { name: ar.biz.openNamed.replace('{{name}}', 'سبا الثاني') })).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.biz.register })).toBeNull();
});
