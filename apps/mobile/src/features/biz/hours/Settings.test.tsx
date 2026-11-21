import { fireEvent, screen } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { businessSetup } from '@/test/biz';

import { BizGate } from '../BizGate';
import { Settings } from './Settings';

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

async function open() {
  const { backend, businessId, render } = await businessSetup();
  const update = jest.spyOn(backend.biz, 'updateSettings');
  await render(<BizGate><Settings /></BizGate>);
  await screen.findByLabelText(ar.bizSet.prayerMinutes);
  return { backend, businessId, update };
}

test('an out-of-range prayer time is shown under its field and nothing is saved', async () => {
  const { update } = await open();
  await fireEvent.changeText(screen.getByLabelText(ar.bizSet.prayerMinutes), '٥');
  await press(ar.bizSet.save);
  expect(await screen.findByText(ar.bizSet.prayerRange)).toBeTruthy();
  expect(update).not.toHaveBeenCalled();
});

test('the slot interval and booking rules are saved', async () => {
  const { backend, businessId, update } = await open();
  await press('٣٠');
  await fireEvent.changeText(screen.getByLabelText(ar.bizSet.maxDays), '٩٠');
  await fireEvent(screen.getByRole('switch', { name: ar.bizSet.hidePhotos }), 'valueChange', true);
  await press(ar.bizSet.save);
  expect(await screen.findByText(ar.bizSet.saved)).toBeTruthy();
  expect(update).toHaveBeenCalledWith(businessId, expect.objectContaining({ slotIntervalMin: 30, maxDaysAhead: 90, hideStaffPhotos: true }));
  expect(await backend.biz.getSettings(businessId)).toMatchObject({ slotIntervalMin: 30, maxDaysAhead: 90, hideStaffPhotos: true });
});

test('the Arabic name, CR, category, city and sections cannot be edited here', async () => {
  await open();
  expect(screen.getByText('صالون التجربة')).toBeTruthy();
  expect(screen.getByText('1010123456')).toBeTruthy();
  expect(screen.queryByLabelText(ar.bizSet.nameAr)).toBeNull();
  expect(screen.queryByLabelText(ar.bizSet.cr)).toBeNull();
  expect(screen.getAllByText(ar.bizSet.fixed).length).toBeGreaterThan(0);
});

test('a bad latitude is refused', async () => {
  const { update } = await open();
  await fireEvent.changeText(screen.getByLabelText(ar.bizSet.lat), '95');
  await press(ar.bizSet.save);
  expect(await screen.findByText(ar.bizSet.latRange)).toBeTruthy();
  expect(update).not.toHaveBeenCalled();
});
