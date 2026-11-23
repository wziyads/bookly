import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { businessSetup } from '@/test/biz';
import { setMockParams } from '@/test/render';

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
