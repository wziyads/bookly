import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { businessSetup, renderAsStaff, renderInBusiness } from '@/test/biz';
import { mockRouter } from '@/test/render';

import { BizGate } from '../BizGate';
import { Clients } from './Clients';


test('clients are listed with their visits, latest visit first', async () => {
  await renderInBusiness(<BizGate><Clients /></BizGate>);
  expect(await screen.findByText('فهد السبيعي')).toBeTruthy();
  expect(screen.getByText('سلمان العنزي')).toBeTruthy();
  expect(screen.getByText('+966500000201')).toBeTruthy();
  expect(screen.getByText(ar.bizClients.visitsN.one)).toBeTruthy();
  expect(screen.getByText(ar.bizClients.visitsN.few.replace('{{n}}', '٠'))).toBeTruthy();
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
  expect(await screen.findByText(ar.bizClients.noShowsN.two)).toBeTruthy();
});

// Plan 32: a venue's client who only came for site visits stays in the list, tagged «زائر».
test('only a site visitor is tagged «زائر», in the row and in what a screen reader hears', async () => {
  const { backend, businessId, render } = await businessSetup();
  const real = backend.biz.clients.bind(backend.biz);
  jest.spyOn(backend.biz, 'clients').mockImplementation(async (id, search, offset) =>
    (await real(id, search, offset)).map((c) => ({ ...c, visitor: c.phone === '+966500000202' })));
  expect((await real(businessId)).map((c) => c.phone)).toEqual(['+966500000201', '+966500000202']);
  await render(<BizGate><Clients /></BizGate>);
  const visitor = await screen.findByTestId('client-+966500000202');
  expect(within(visitor).getByText(ar.bizClients.visitor)).toBeTruthy();
  expect(visitor.props.accessibilityLabel).toBe(`سلمان العنزي، ${ar.bizClients.visitor}`);
  const regular = screen.getByTestId('client-+966500000201');
  expect(within(regular).queryByText(ar.bizClients.visitor)).toBeNull();
  expect(regular.props.accessibilityLabel).toBe('فهد السبيعي');
  expect(screen.getAllByText(ar.bizClients.visitor)).toHaveLength(1);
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

// Plan 33: at a venue «زيارة» is the site visit, so a client's completed bookings are counted as completed bookings there.
test('at a venue the counts read completed bookings; elsewhere they read visits', async () => {
  const venue = await businessSetup({ categorySlug: 'venue', serves: 'both', nameAr: 'قاعة التجربة' });
  const view = await venue.render(<BizGate><Clients /></BizGate>);
  // last night's event in the hall
  const row = await screen.findByTestId('client-+966500000312');
  expect(within(row).getByText(ar.bizClients.doneN.one)).toBeTruthy();
  expect(within(row).getByText(new RegExp(`^${ar.bizClients.lastDone.replace('{{date}}', '')}`))).toBeTruthy();
  expect(screen.queryByText(ar.bizClients.visitsN.one)).toBeNull();
  await view.unmount();
  await renderInBusiness(<BizGate><Clients /></BizGate>);
  const barber = await screen.findByTestId('client-+966500000201');
  expect(within(barber).getByText(ar.bizClients.visitsN.one)).toBeTruthy();
  expect(screen.queryByText(ar.bizClients.doneN.one)).toBeNull();
});
