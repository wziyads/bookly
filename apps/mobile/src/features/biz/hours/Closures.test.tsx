import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { businessSetup } from '@/test/biz';

import { BizGate } from '../BizGate';
import { Closures } from './Closures';

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

async function open() {
  const { backend, businessId, render } = await businessSetup();
  const addTimeOff = jest.spyOn(backend.biz, 'addTimeOff');
  const addOverride = jest.spyOn(backend.biz, 'addOverride');
  await render(<BizGate><Closures /></BizGate>);
  await screen.findByText(ar.bizClose.title);
  return { backend, businessId, addTimeOff, addOverride };
}

test('closing the business for one day covers that whole Riyadh day', async () => {
  const { businessId, addTimeOff } = await open();
  await fireEvent.press(screen.getByRole('button', { name: ar.bizClose.closeBusiness }));
  await fireEvent.changeText(screen.getByLabelText(ar.bizClose.reason), 'العيد');
  await press(ar.bizClose.add);
  await waitFor(() => expect(addTimeOff).toHaveBeenCalled());
  const [id, off] = addTimeOff.mock.calls[0];
  expect(id).toBe(businessId);
  expect(off.staffId).toBeNull();
  expect(new Date(off.startsAt).getTime()).toBe(new Date('2026-11-22T00:00:00+03:00').getTime());
  expect(new Date(off.endsAt).getTime()).toBe(new Date('2026-11-23T00:00:00+03:00').getTime());
  expect(off.reason).toBe('العيد');
  expect(await screen.findByText(ar.bizClose.closedAll)).toBeTruthy();
});

test('time off over a booking says how many need attention', async () => {
  await open();
  await fireEvent.press(screen.getByRole('button', { name: ar.bizClose.staffOff }));
  await press(ar.bizClose.add); // first team member, today 09:00–17:00: covers their 09:30 booking
  expect(await screen.findByText(ar.bizEd.affected.one)).toBeTruthy();
});

test('special hours on a day make one override per chosen team member', async () => {
  const { backend, businessId, addOverride } = await open();
  await fireEvent.press(screen.getByRole('button', { name: ar.bizClose.special }));
  await fireEvent.changeText(screen.getByLabelText(ar.bizClose.startTime), '16:00');
  await fireEvent.changeText(screen.getByLabelText(ar.bizClose.endTime), '٠١:٠٠');
  await press(ar.bizClose.add);
  const staff = await backend.biz.listStaff(businessId);
  await waitFor(() => expect(addOverride).toHaveBeenCalledTimes(staff.length));
  expect(addOverride.mock.calls.map((c) => c[0])).toEqual(staff.map((m) => ({ staffId: m.id, day: '2026-11-22', start: '16:00', end: '01:00' })));
});

test('an end before the start is refused for time off', async () => {
  const { addTimeOff } = await open();
  await fireEvent.press(screen.getByRole('button', { name: ar.bizClose.staffOff }));
  await fireEvent.changeText(screen.getByLabelText(ar.bizClose.endTime), '08:00');
  await press(ar.bizClose.add);
  expect(await screen.findByText(ar.bizClose.endBeforeStart)).toBeTruthy();
  expect(addTimeOff).not.toHaveBeenCalled();
});
