import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { businessSetup, renderAsStaff, renderInBusiness } from '@/test/biz';
import { mockRouter } from '@/test/render';

import { BizGate } from '../BizGate';
import { Clients } from './Clients';

const n = (s: string, count: string) => s.replace('{{count}}', count);

test('clients are listed with their visits, latest visit first', async () => {
  await renderInBusiness(<BizGate><Clients /></BizGate>);
  expect(await screen.findByText('فهد السبيعي')).toBeTruthy();
  expect(screen.getByText('سلمان العنزي')).toBeTruthy();
  expect(screen.getByText('+966500000201')).toBeTruthy();
  expect(screen.getByText(ar.bizClients.visitsOne)).toBeTruthy();
  expect(screen.getByText(n(ar.bizClients.visits, '٠'))).toBeTruthy();
  const names = screen.getAllByTestId(/^client-/).map((c) => c.props.testID);
  expect(names).toEqual(['client-+966500000201', 'client-+966500000202']);
});

test('search by the last digits of the mobile number', async () => {
  await renderInBusiness(<BizGate><Clients /></BizGate>);
  await screen.findByText('فهد السبيعي');
  await fireEvent.changeText(screen.getByLabelText(ar.bizClients.search), '٠٢٠٢');
  await waitFor(() => expect(screen.queryByText('فهد السبيعي')).toBeNull());
  expect(await screen.findByText('سلمان العنزي')).toBeTruthy();
});

test('a client who missed two bookings is flagged', async () => {
  const { backend, businessId, render } = await businessSetup();
  const [svc] = await backend.biz.listServices(businessId);
  const [m] = await backend.biz.listStaff(businessId);
  for (const start of ['2026-11-21T06:00:00Z', '2026-11-21T08:00:00Z']) {
    const id = await backend.biz.addWalkIn({ serviceId: svc.id, staffId: m.id, start, name: 'فهد', phone: '0500000201' });
    await backend.biz.setStatus(id, 'no_show');
  }
  await render(<BizGate><Clients /></BizGate>);
  expect(await screen.findByText(n(ar.bizClients.noShows, '٢'))).toBeTruthy();
});

test('a client opens their detail screen', async () => {
  await renderInBusiness(<BizGate><Clients /></BizGate>);
  await fireEvent.press(await screen.findByTestId('client-+966500000202'));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/biz/client/[phone]', params: { phone: '+966500000202' } });
});

test('a team member never asks for the client list', async () => {
  const { backend } = await renderAsStaff(<BizGate><Clients /></BizGate>);
  const spy = jest.spyOn(backend.biz, 'clients');
  await screen.findByText(ar.errors.forbidden);
  expect(spy).not.toHaveBeenCalled();
});
