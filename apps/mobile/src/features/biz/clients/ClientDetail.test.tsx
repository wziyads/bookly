import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { businessSetup } from '@/test/biz';
import { mockRouter, setMockParams } from '@/test/render';

import { BizGate } from '../BizGate';
import { ClientDetail } from './ClientDetail';

async function open(phone = '+966500000201') {
  const { backend, businessId, render } = await businessSetup();
  setMockParams({ phone });
  await render(<BizGate><ClientDetail /></BizGate>);
  await screen.findByText('فهد السبيعي');
  return { backend, businessId };
}

test('shows the client, their bookings newest first, and a call button', async () => {
  const { backend, businessId } = await open();
  expect(screen.getByRole('button', { name: ar.bizClients.call })).toBeTruthy();
  const history = await backend.biz.clientHistory(businessId, '+966500000201');
  expect(history).toHaveLength(2);
  const rows = screen.getAllByTestId(/^history-/).map((r) => r.props.testID.slice(8));
  expect(rows).toEqual(history.map((b) => b.id));
});

test('a note is saved for the business, with a character counter in Arabic digits', async () => {
  const { backend, businessId } = await open();
  await fireEvent.changeText(screen.getByLabelText(ar.bizClients.note), 'يفضل خالد.');
  expect(screen.getByText('١٠/١٠٠٠')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.bizClients.saveNote }));
  expect(await screen.findByText(ar.bizClients.noteSaved)).toBeTruthy();
  await waitFor(async () => expect((await backend.biz.clients(businessId))[0].note).toBe('يفضل خالد.'));
});

// Plan 32: the header reads the same business_clients row as the list, so a site visitor is tagged here too.
test('a venue\'s site visitor is tagged «زائر» under their name; an ordinary client is not', async () => {
  const venue = await businessSetup({ categorySlug: 'venue', serves: 'both', nameAr: 'قاعة التجربة' });
  setMockParams({ phone: '+966500000311' });
  const view = await venue.render(<BizGate><ClientDetail /></BizGate>);
  expect(await screen.findByText('منيرة العتيبي')).toBeTruthy();
  expect(screen.getByText(ar.bizClients.visitor)).toBeTruthy();
  await view.unmount();
  await open();
  expect(screen.queryByText(ar.bizClients.visitor)).toBeNull();
});

// Plan 33: at a venue the client's hall bookings are listed above their other bookings, each opening its page.
test('a venue client sees their hall bookings in their own section, and a tap opens the booking', async () => {
  const venue = await businessSetup({ categorySlug: 'venue', serves: 'both', nameAr: 'قاعة التجربة' });
  const [hall] = await venue.backend.biz.clientVenueHistory(venue.businessId, '+966500000302');
  setMockParams({ phone: '+966500000302' });
  await venue.render(<BizGate><ClientDetail /></BizGate>);
  expect(await screen.findByText(ar.bizClients.venueBookings)).toBeTruthy();
  expect(screen.getAllByText('سلمان العنزي').length).toBeGreaterThan(0);
  // a hall-only customer is no visitor
  expect(screen.queryByText(ar.bizClients.visitor)).toBeNull();
  await fireEvent.press(screen.getByTestId(`venue-booking-${hall.id}`));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/biz/venue-booking/[id]', params: { id: hall.id, day: hall.day } });
});

test('a venue client with both kinds: the hall bookings come before the other bookings', async () => {
  const venue = await businessSetup({ categorySlug: 'venue', serves: 'both', nameAr: 'قاعة التجربة' });
  const [hall] = await venue.backend.biz.clientVenueHistory(venue.businessId, '+966500000312');
  const [visit] = await venue.backend.biz.clientHistory(venue.businessId, '+966500000312');
  setMockParams({ phone: '+966500000312' });
  await venue.render(<BizGate><ClientDetail /></BizGate>);
  await screen.findByText(ar.bizClients.venueBookings);
  const order = screen.getAllByTestId(/^(venue-booking|history)-/).map((r) => r.props.testID);
  expect(order).toEqual([`venue-booking-${hall.id}`, `history-${visit.id}`]);
});

test('a client of a business that is not a venue: no hall bookings are asked for', async () => {
  const { backend, render } = await businessSetup();
  const spy = jest.spyOn(backend.biz, 'clientVenueHistory');
  setMockParams({ phone: '+966500000201' });
  await render(<BizGate><ClientDetail /></BizGate>);
  await screen.findByText('فهد السبيعي');
  expect(screen.queryByText(ar.bizClients.venueBookings)).toBeNull();
  expect(spy).not.toHaveBeenCalled();
});

test('at a venue the header counts completed bookings; elsewhere it counts visits', async () => {
  const venue = await businessSetup({ categorySlug: 'venue', serves: 'both', nameAr: 'قاعة التجربة' });
  setMockParams({ phone: '+966500000312' });
  const view = await venue.render(<BizGate><ClientDetail /></BizGate>);
  expect(await screen.findByText(ar.bizClients.doneN.one)).toBeTruthy();
  expect(screen.queryByText(ar.bizClients.visitsN.one)).toBeNull();
  await view.unmount();
  await open();
  expect(screen.getByText(ar.bizClients.visitsN.one)).toBeTruthy();
  expect(screen.queryByText(ar.bizClients.doneN.one)).toBeNull();
});
