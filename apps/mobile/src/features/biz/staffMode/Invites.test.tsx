import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { demoInvitee } from '@/test/biz';
import { mockRouter, renderWithProviders } from '@/test/render';

import { Invites } from './Invites';

const body = (name: string) => ar.bizInvite.body.replace('{{business}}', 'صالون التجربة').replace('{{name}}', name);

test('an invite can be accepted, which adds the staff role and opens business mode', async () => {
  const { backend, businessId, staffId, staffName } = await demoInvitee();
  await renderWithProviders(<Invites />, { backend });
  expect(await screen.findByText(body(staffName))).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.bizInvite.accept }));
  expect(await screen.findByText(ar.bizInvite.accepted)).toBeTruthy();
  expect(await backend.biz.myBusinesses()).toEqual([expect.objectContaining({ id: businessId, role: 'staff', staffId })]);
  await fireEvent.press(screen.getByRole('button', { name: ar.bizInvite.openBusiness }));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/calendar'));
  expect(JSON.parse((await AsyncStorage.getItem('mode'))!).businessId).toBe(businessId);
});

test('declining removes the invite and links nothing', async () => {
  const { backend, staffName } = await demoInvitee();
  await renderWithProviders(<Invites />, { backend });
  await screen.findByText(body(staffName));
  await fireEvent.press(screen.getByRole('button', { name: ar.bizInvite.decline }));
  await waitFor(() => expect(screen.queryByText(body(staffName))).toBeNull());
  expect(await backend.biz.myBusinesses()).toEqual([]);
  expect(await backend.biz.myInvites()).toEqual([]);
});

test('with no invites nothing is shown', async () => {
  await renderWithProviders(<Invites />, { signedIn: true });
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText(ar.bizInvite.title)).toBeNull();
});
