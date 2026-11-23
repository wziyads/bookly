import { fireEvent, screen } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { businessSetup, renderInBusiness } from '@/test/biz';
import { mockRouter } from '@/test/render';

import { BizGate } from '../BizGate';
import { Manage } from './Manage';

test('lists services and staff, and opens the editors', async () => {
  await renderInBusiness(<BizGate><Manage /></BizGate>);
  await fireEvent.press(await screen.findByRole('button', { name: 'قص شعر' }));
  expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/biz/service/[id]', params: { id: expect.any(String) } });
  await fireEvent.press(screen.getAllByRole('button', { name: ar.bizEd.add })[0]);
  expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/biz/service/[id]', params: { id: 'new' } });
  expect(screen.getByRole('button', { name: 'خالد العتيبي' })).toBeTruthy();
});

test('an inactive service is labelled', async () => {
  const { backend, businessId, render } = await businessSetup();
  const [svc] = await backend.biz.listServices(businessId);
  await backend.biz.setServiceActive(svc.id, false);
  await render(<BizGate><Manage /></BizGate>);
  expect(await screen.findByText(ar.bizEd.inactive)).toBeTruthy();
});
