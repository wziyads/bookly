import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { businessSetup } from '@/test/biz';

import { BizGate } from '../BizGate';
import { Photos } from './Photos';
import { pickImage } from './pickImage';

jest.mock('./pickImage', () => ({ pickImage: jest.fn() }));
const pick = pickImage as jest.MockedFunction<typeof pickImage>;

test('adding a photo shows it and the count', async () => {
  pick.mockResolvedValue('file:///shop.jpg');
  const { backend, businessId, render } = await businessSetup();
  await render(<BizGate><Photos /></BizGate>);
  expect(await screen.findByText(ar.bizPhotos.count.replace('{{count}}', '٠'))).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.bizPhotos.add }));
  expect(await screen.findByText(ar.bizPhotos.count.replace('{{count}}', '١'))).toBeTruthy();
  expect(screen.getAllByTestId('business-photo')).toHaveLength(1);
  expect((await backend.biz.listPhotos(businessId)).map((p) => p.path)).toEqual(['file:///shop.jpg']);
});

test('a cancelled pick adds nothing', async () => {
  pick.mockResolvedValue(null);
  const { backend, businessId, render } = await businessSetup();
  await render(<BizGate><Photos /></BizGate>);
  await fireEvent.press(await screen.findByRole('button', { name: ar.bizPhotos.add }));
  await waitFor(() => expect(pick).toHaveBeenCalled());
  expect(await backend.biz.listPhotos(businessId)).toEqual([]);
});

test('at six photos the add button is disabled; removing one frees it', async () => {
  const { backend, businessId, render } = await businessSetup();
  for (let i = 1; i <= 6; i++) await backend.biz.addPhoto(businessId, `file:///p${i}.jpg`);
  await render(<BizGate><Photos /></BizGate>);
  const add = await screen.findByRole('button', { name: ar.bizPhotos.add });
  expect(add.props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(screen.getAllByRole('button', { name: ar.bizPhotos.remove })[0]);
  await waitFor(() => expect(screen.getByRole('button', { name: ar.bizPhotos.add }).props.accessibilityState.disabled).toBe(false));
  expect(await backend.biz.listPhotos(businessId)).toHaveLength(5);
});
