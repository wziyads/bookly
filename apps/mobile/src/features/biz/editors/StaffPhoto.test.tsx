import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { businessSetup } from '@/test/biz';
import { setMockParams } from '@/test/render';

import { BizGate } from '../BizGate';
import { pickImage } from '../photos/pickImage';
import { StaffEditor } from './StaffEditor';

jest.mock('../photos/pickImage', () => ({ pickImage: jest.fn() }));

test('the owner adds, then removes, a staff photo', async () => {
  (pickImage as jest.Mock).mockResolvedValue('file:///face.jpg');
  const { backend, businessId, render } = await businessSetup();
  const [m] = await backend.biz.listStaff(businessId);
  setMockParams({ id: m.id });
  await render(<BizGate><StaffEditor /></BizGate>);
  await fireEvent.press(await screen.findByRole('button', { name: ar.bizPhotos.staffAdd }));
  await waitFor(async () => expect((await backend.biz.listStaff(businessId))[0].photoPath).toBe('file:///face.jpg'));
  await fireEvent.press(await screen.findByRole('button', { name: ar.bizPhotos.staffRemove }));
  await waitFor(async () => expect((await backend.biz.listStaff(businessId))[0].photoPath).toBeNull());
});
