import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { localDigits } from '@/lib/digits';
import { businessSetup } from '@/test/biz';
import { setMockParams } from '@/test/render';

import { BizGate } from '../BizGate';
import { HoursEditor } from './HoursEditor';

const field = (day: number, part: 'from' | 'to', n: number) =>
  screen.getByLabelText(ar.bizHours.field.replace('{{day}}', ar.business.weekday[day as 0]).replace('{{part}}', ar.bizHours[part])
    .replace('{{n}}', localDigits(String(n), 'ar')));
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

async function open() {
  const { backend, businessId, render } = await businessSetup();
  const [first, second] = await backend.biz.listStaff(businessId);
  setMockParams({ staffId: first.id });
  const setShifts = jest.spyOn(backend.biz, 'setShifts');
  await render(<BizGate><HoursEditor /></BizGate>);
  await screen.findByText(ar.bizHours.hoursOf.replace('{{name}}', first.name));
  return { backend, businessId, first, second, setShifts };
}

test('split hours with a shift past midnight are saved for that day', async () => {
  const { first, setShifts } = await open();
  await fireEvent.changeText(field(0, 'to', 1), '12:00');
  await fireEvent.changeText(field(0, 'to', 2), '٠٢:٠٠');
  expect(screen.getByText(ar.bizHours.nextDay.replace('{{end}}', '٢:٠٠ ص'))).toBeTruthy();
  await press(ar.bizEd.save);
  await waitFor(() => expect(setShifts).toHaveBeenCalledTimes(1));
  const [staffId, schedule, rows] = setShifts.mock.calls[0];
  expect([staffId, schedule]).toEqual([first.id, 'regular']);
  expect(rows.filter((r) => r.weekday === 0)).toEqual([{ weekday: 0, start: '09:00', end: '12:00' }, { weekday: 0, start: '16:00', end: '02:00' }]);
  expect(rows.filter((r) => r.weekday === 1)).toHaveLength(2);
});

test('overlapping shifts on one day are flagged before saving', async () => {
  const { setShifts } = await open();
  await fireEvent.changeText(field(0, 'to', 1), '17:00');
  await press(ar.bizEd.save);
  expect(await screen.findByText(ar.errors.shift_overlap)).toBeTruthy();
  expect(setShifts).not.toHaveBeenCalled();
});

test('a badly written time is flagged under the day', async () => {
  const { setShifts } = await open();
  await fireEvent.changeText(field(0, 'from', 1), '9');
  await press(ar.bizEd.save);
  expect(await screen.findByText(ar.bizHours.badTime)).toBeTruthy();
  expect(setShifts).not.toHaveBeenCalled();
});

test('apply to all team members saves the same rows for each active one', async () => {
  const { first, second, setShifts } = await open();
  await fireEvent(screen.getByRole('switch', { name: ar.bizHours.applyAll }), 'valueChange', true);
  await press(ar.bizEd.save);
  await waitFor(() => expect(setShifts).toHaveBeenCalledTimes(2));
  expect(setShifts.mock.calls.map((c) => c[0]).sort()).toEqual([first.id, second.id].sort());
  expect(setShifts.mock.calls[0][2]).toEqual(setShifts.mock.calls[1][2]);
});

test('Ramadan hours are their own schedule and start empty', async () => {
  const { setShifts } = await open();
  await fireEvent.press(screen.getByRole('radio', { name: ar.bizHours.ramadan }));
  expect(screen.getByText(ar.bizHours.ramadanNote)).toBeTruthy();
  expect(screen.getAllByText(ar.bizHours.closed)).toHaveLength(7);
  await press(ar.bizEd.save);
  await waitFor(() => expect(setShifts).toHaveBeenCalledWith(expect.any(String), 'ramadan', []));
});

test('shortening hours over a booking says how many need attention', async () => {
  await open();
  await fireEvent.changeText(field(0, 'from', 1), '10:00'); // the sample booking at 09:30 today (Sunday) is now outside
  await press(ar.bizEd.save);
  expect(await screen.findByText(ar.bizEd.affected.one)).toBeTruthy();
});

test("inside a day's card the fields say only from and to; a screen reader also hears the day and which shift", async () => {
  await open();
  expect(screen.getAllByText(ar.bizHours.from).length).toBeGreaterThan(0);
  expect(screen.getAllByText(ar.bizHours.to).length).toBe(screen.getAllByText(ar.bizHours.from).length);
  expect(field(0, 'from', 1)).toBeTruthy();
});
