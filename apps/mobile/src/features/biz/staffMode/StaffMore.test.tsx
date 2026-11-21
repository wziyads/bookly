import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { renderAsStaff, renderInBusiness } from '@/test/biz';
import { mockRouter } from '@/test/render';

import { BizGate } from '../BizGate';
import { More } from '../More';

test('a team member controls their own photo', async () => {
  const { backend, staffId } = await renderAsStaff(<BizGate><More /></BizGate>);
  const spy = jest.spyOn(backend.biz, 'setMyPhotoVisible');
  const sw = await screen.findByRole('switch', { name: ar.bizInvite.myPhoto });
  expect(sw.props.value).toBe(false);
  await fireEvent(sw, 'valueChange', true);
  await waitFor(() => expect(spy).toHaveBeenCalledWith(staffId, true));
});

test('a team member can leave the business and is returned to customer mode', async () => {
  const { backend, staffId } = await renderAsStaff(<BizGate><More /></BizGate>);
  const leave = jest.spyOn(backend.biz, 'leaveStaff');
  await fireEvent.press(await screen.findByRole('button', { name: ar.biz.leave }));
  await fireEvent.press(screen.getByRole('button', { name: ar.biz.leaveConfirm }));
  await waitFor(() => expect(leave).toHaveBeenCalledWith(staffId));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
  expect(await AsyncStorage.getItem('mode')).toBeNull();
});

test('the owner has no photo switch for themself here', async () => {
  await renderInBusiness(<BizGate><More /></BizGate>);
  await screen.findByText(ar.biz.roleOwner);
  expect(screen.queryByRole('switch', { name: ar.bizInvite.myPhoto })).toBeNull();
});
