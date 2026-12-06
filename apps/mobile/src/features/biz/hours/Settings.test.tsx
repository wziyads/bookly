import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { Linking } from 'react-native';

import { ar } from '@/i18n/ar';
import { businessSetup, DEMO_USER, ownerWithStatus } from '@/test/biz';
import { expectNoAutocorrect, expectRightAbove, renderWithProviders } from '@/test/render';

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

test('a suspended business shows the name and CR as fixed text', async () => {
  const { backend, businessId } = await ownerWithStatus('suspended');
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  await renderWithProviders(<BizGate><Settings /></BizGate>, { backend });
  await screen.findByLabelText(ar.bizSet.prayerMinutes);
  expect(screen.getByText('صالون التجربة')).toBeTruthy();
  expect(screen.getByText('1010123456')).toBeTruthy();
  expect(screen.queryByLabelText(ar.bizSet.nameAr)).toBeNull();
  expect(screen.queryByLabelText(ar.bizSet.cr)).toBeNull();
});

describe('before approval', () => {
  const openAs = async (status: 'pending' | 'rejected') => {
    const { backend, businessId } = await ownerWithStatus(status);
    await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
    const update = jest.spyOn(backend.biz, 'updateSettings');
    await renderWithProviders(<BizGate><Settings /></BizGate>, { backend });
    await screen.findByLabelText(ar.bizSet.prayerMinutes);
    return { backend, businessId, update };
  };

  test('the Arabic name and CR can be corrected and are saved', async () => {
    const { backend, businessId, update } = await openAs('rejected');
    expect(screen.getByLabelText(ar.bizSet.nameAr).props.value).toBe('صالون التجربة');
    expect(screen.getByLabelText(ar.bizSet.cr).props.value).toBe('1010123456');
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.nameAr), 'صالون الصحيح');
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.cr), '٢٠٢٠٣٠٣٠٤٠');
    await press(ar.bizSet.save);
    expect(await screen.findByText(ar.bizSet.saved)).toBeTruthy();
    expect(update).toHaveBeenCalledWith(businessId, expect.objectContaining({ nameAr: 'صالون الصحيح', crNumber: '2020303040' }));
    expect(await backend.biz.getSettings(businessId)).toMatchObject({ nameAr: 'صالون الصحيح', crNumber: '2020303040' });
  });

  test('a short CR is refused under its field and nothing is saved', async () => {
    const { update } = await openAs('rejected');
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.cr), '٠١٢٣');
    await press(ar.bizSet.save);
    expect(await screen.findByText(ar.errors.bad_cr)).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
  });

  test('an empty name is refused', async () => {
    const { update } = await openAs('pending');
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.nameAr), '  ');
    await press(ar.bizSet.save);
    expect(await screen.findByText(ar.errors.name_required)).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
  });

  test('unchanged name and CR are not sent', async () => {
    const { update } = await openAs('rejected');
    await press(ar.bizSet.save);
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0][1]).not.toHaveProperty('nameAr');
    expect(update.mock.calls[0][1]).not.toHaveProperty('crNumber');
  });
});

test('a bad latitude is refused', async () => {
  const { update } = await open();
  await fireEvent.changeText(screen.getByLabelText(ar.bizSet.lat), '95');
  await press(ar.bizSet.save);
  expect(await screen.findByText(ar.bizSet.latRange)).toBeTruthy();
  expect(update).not.toHaveBeenCalled();
});

describe('the location on the map', () => {
  const at = (latitude: number, longitude: number, accuracy: number | null) =>
    jest.mocked(Location.getCurrentPositionAsync).mockResolvedValueOnce({ coords: { latitude, longitude, accuracy }, timestamp: 0 } as never);
  const value = (label: string) => screen.getByLabelText(label).props.value;

  test('at the business, a tap fills both numbers, which can be checked on the map and are saved only with the rest', async () => {
    const openUrl = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    const { businessId, update } = await open();
    expect(screen.queryByRole('button', { name: ar.bizSet.showMap })).toBeNull(); // nowhere to show yet
    at(26.33512345678, 43.98, 12);
    await press(ar.bizSet.useHere);
    expect(await screen.findByText(ar.bizSet.hereSet)).toBeTruthy();
    expect([value(ar.bizSet.lat), value(ar.bizSet.lng)]).toEqual(['26.335123', '43.98']);
    expect(update).not.toHaveBeenCalled();
    await press(ar.bizSet.showMap);
    expect(openUrl).toHaveBeenCalledWith(expect.stringContaining('26.335123,43.98'));
    await press(ar.bizSet.save);
    expect(await screen.findByText(ar.bizSet.saved)).toBeTruthy();
    expect(update).toHaveBeenCalledWith(businessId, expect.objectContaining({ lat: 26.335123, lng: 43.98 }));
    openUrl.mockRestore();
  });

  test('what was typed while the phone looked for the location stays', async () => {
    let found: (v: unknown) => void = () => {};
    jest.mocked(Location.getCurrentPositionAsync).mockReturnValueOnce(new Promise((r) => { found = r; }) as never);
    await open();
    await press(ar.bizSet.useHere);
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.address), 'شارع الملك');
    found({ coords: { latitude: 26.3, longitude: 43.9, accuracy: 10 }, timestamp: 0 });
    expect(await screen.findByText(ar.bizSet.hereSet)).toBeTruthy();
    expect(value(ar.bizSet.address)).toBe('شارع الملك');
  });

  test('an approximate location is not good enough for a business', async () => {
    await open();
    at(26.3, 43.9, 5000);
    await press(ar.bizSet.useHere);
    expect(await screen.findByText(ar.bizSet.hereRough)).toBeTruthy();
    expect([value(ar.bizSet.lat), value(ar.bizSet.lng)]).toEqual(['', '']);
    expect(screen.queryByText(ar.bizSet.hereSet)).toBeNull();
  });

  test('refused: the settings are offered, and the numbers can still be typed', async () => {
    jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValueOnce({ status: 'denied', granted: false, canAskAgain: false } as never);
    const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    await open();
    await press(ar.bizSet.useHere);
    expect(await screen.findByText(ar.bizSet.hereDenied)).toBeTruthy();
    await press(ar.booking.openSettings);
    expect(settings).toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.lat), '26.33');
    expect(value(ar.bizSet.lat)).toBe('26.33');
    settings.mockRestore();
  });

  test('a location that cannot be found is explained', async () => {
    jest.mocked(Location.getCurrentPositionAsync).mockRejectedValueOnce(new Error('off'));
    await open();
    await press(ar.bizSet.useHere);
    expect(await screen.findByText(ar.booking.locationFailed)).toBeTruthy();
  });

  test('both numbers pasted into one field fill both', async () => {
    await open();
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.lng), '26.335, 43.98');
    expect([value(ar.bizSet.lat), value(ar.bizSet.lng)]).toEqual(['26.335', '43.98']);
    expect(screen.getByRole('button', { name: ar.bizSet.showMap })).toBeTruthy();
  });

  test('numbers changed by hand are no longer "your location"', async () => {
    await open();
    at(26.3, 43.9, 10);
    await press(ar.bizSet.useHere);
    await screen.findByText(ar.bizSet.hereSet);
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.lat), '26.4');
    expect(screen.queryByText(ar.bizSet.hereSet)).toBeNull();
  });
});

describe('home visits', () => {
  test('a barber turns them on with a radius, a travel fee and a travel time', async () => {
    const { backend, businessId, update } = await open();
    expect(screen.getByText(ar.bizSet.homeVisits)).toBeTruthy();
    expect(screen.queryByLabelText(ar.bizSet.homeRadius)).toBeNull();
    await fireEvent(screen.getByRole('switch', { name: ar.bizSet.homeVisitsOn }), 'valueChange', true);
    expect(screen.getByLabelText(ar.bizSet.homeRadius).props.value).toBe('10');
    // The sample business has no location yet: customers could not book, so the owner is told.
    expect(screen.getByText(ar.bizSet.homeNeedsLocation)).toBeTruthy();
    await press(ar.bizSet.save);
    expect(await screen.findAllByText(ar.bizSet.homeLocationRequired)).toHaveLength(2);
    expect(update).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.lat), '26.33');
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.lng), '43.97');
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.homeRadius), '١٥');
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.homeFee), '٢٠٫٥');
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.homeTravel), '٤٥');
    await press(ar.bizSet.save);
    expect(await screen.findByText(ar.bizSet.saved)).toBeTruthy();
    expect(update).toHaveBeenCalledWith(businessId, expect.objectContaining({ homeVisits: true, homeRadiusKm: 15, homeFee: 20.5, homeTravelMin: 45 }));
    expect(await backend.biz.getSettings(businessId)).toMatchObject({ homeVisits: true, homeRadiusKm: 15, homeFee: 20.5, homeTravelMin: 45 });
  });

  test('out-of-range values are shown under their fields and nothing is saved', async () => {
    const { update } = await open();
    await fireEvent(screen.getByRole('switch', { name: ar.bizSet.homeVisitsOn }), 'valueChange', true);
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.homeRadius), '٦٠');
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.homeFee), '٥٠١');
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.homeTravel), '١٣٠');
    await press(ar.bizSet.save);
    expect(await screen.findByText(ar.bizSet.homeRadiusRange)).toBeTruthy();
    expect(screen.getByText(ar.bizSet.homeFeeRange)).toBeTruthy();
    expect(screen.getByText(ar.bizSet.homeTravelRange)).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
  });

  test('with a location set there is no warning', async () => {
    const { backend, businessId, render } = await businessSetup();
    await backend.biz.updateSettings(businessId, { lat: 26.33, lng: 43.97, homeVisits: true });
    await render(<BizGate><Settings /></BizGate>);
    await screen.findByLabelText(ar.bizSet.homeRadius);
    expect(screen.queryByText(ar.bizSet.homeNeedsLocation)).toBeNull();
  });

  test('a spa has no home-visit section and saving leaves them alone', async () => {
    const { backend, render } = await businessSetup({ categorySlug: 'spa', serves: 'both' });
    const update = jest.spyOn(backend.biz, 'updateSettings');
    await render(<BizGate><Settings /></BizGate>);
    await screen.findByLabelText(ar.bizSet.prayerMinutes);
    expect(screen.queryByText(ar.bizSet.homeVisits)).toBeNull();
    expect(screen.queryByRole('switch', { name: ar.bizSet.homeVisitsOn })).toBeNull();
    await press(ar.bizSet.save);
    expect(await screen.findByText(ar.bizSet.saved)).toBeTruthy();
    expect(update.mock.calls[0][1]).not.toHaveProperty('homeVisits');
  });
});

test('group bookings: no switch for a barber, and saving does not mention them', async () => {
  const { update } = await open();
  expect(screen.queryByText(ar.bizSet.groupBookings)).toBeNull();
  await press(ar.bizSet.save);
  expect(await screen.findByText(ar.bizSet.saved)).toBeTruthy();
  expect(update.mock.calls[0][1]).not.toHaveProperty('groupBookings');
});

test('an event service turns group bookings on; the switch is sent only once changed', async () => {
  const { backend, businessId, render } = await businessSetup({ categorySlug: 'event_service', serves: 'women' });
  const update = jest.spyOn(backend.biz, 'updateSettings');
  await render(<BizGate><Settings /></BizGate>);
  expect(await screen.findByText(ar.bizSet.groupBookings)).toBeTruthy();
  expect(screen.getByText(ar.bizSet.groupBookingsHint)).toBeTruthy();
  await press(ar.bizSet.save);
  await screen.findByText(ar.bizSet.saved);
  expect(update.mock.calls[0][1]).not.toHaveProperty('groupBookings');
  await fireEvent(screen.getByRole('switch', { name: ar.bizSet.groupBookingsOn }), 'valueChange', true);
  await press(ar.bizSet.save);
  await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
  expect(update.mock.calls[1][1]).toMatchObject({ groupBookings: true });
  expect((await backend.biz.getSettings(businessId)).groupBookings).toBe(true);
});

test('the English business name is not autocorrected; the description is left to the keyboard', async () => {
  await open();
  expectNoAutocorrect(screen.getByLabelText(ar.bizSet.nameEn));
  expect(screen.getByLabelText(ar.bizSet.description).props.autoCorrect).toBeUndefined();
});

test("a field's error goes as soon as that field is changed, not at the next save", async () => {
  await open();
  await fireEvent.changeText(screen.getByLabelText(ar.bizSet.prayerMinutes), '٥');
  await fireEvent.changeText(screen.getByLabelText(ar.bizSet.maxDays), '0');
  await press(ar.bizSet.save);
  expect(await screen.findByText(ar.bizSet.prayerRange)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(ar.bizSet.prayerMinutes), '٢٠');
  expect(screen.queryByText(ar.bizSet.prayerRange)).toBeNull();
  expect(screen.getByText(ar.bizSet.daysRange)).toBeTruthy(); // another field's error stays
  await fireEvent.changeText(screen.getByLabelText(ar.bizSet.maxDays), '٣٠');
  expect(screen.queryByText(ar.bizSet.daysRange)).toBeNull();
});

test('a refused save says right above the button to check the fields above, until they are fixed', async () => {
  await open();
  await fireEvent.changeText(screen.getByLabelText(ar.bizSet.nameEn), 'x'.repeat(81));
  await press(ar.bizSet.save);
  expectRightAbove(await screen.findByText(ar.common.checkAbove), ar.bizSet.save);
  await fireEvent.changeText(screen.getByLabelText(ar.bizSet.nameEn), 'Trial Salon');
  expect(screen.queryByText(ar.common.checkAbove)).toBeNull();
});

// Plan 52 (0063): the English district and description, shown only where the backend can store them.
describe('the English district and description', () => {
  test('are saved (demo backend)', async () => {
    const { backend, businessId, update } = await open();
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.districtEn), ' Al Safra ');
    await fireEvent.changeText(screen.getByLabelText(ar.bizSet.descriptionEn), 'Fast service');
    expect(screen.getAllByText(ar.bizSet.enTextHint)).toHaveLength(2);
    await press(ar.bizSet.save);
    expect(await screen.findByText(ar.bizSet.saved)).toBeTruthy();
    expect(update).toHaveBeenCalledWith(businessId, expect.objectContaining({ districtEn: 'Al Safra', descriptionEn: 'Fast service' }));
    expect(await backend.biz.getSettings(businessId)).toMatchObject({ districtEn: 'Al Safra', descriptionEn: 'Fast service' });
  });

  test('are hidden, and not sent, when the backend cannot store them', async () => {
    const { backend, businessId, render } = await businessSetup();
    (backend as { capabilities: { enText: boolean } }).capabilities = { enText: false };
    const update = jest.spyOn(backend.biz, 'updateSettings');
    await render(<BizGate><Settings /></BizGate>);
    await screen.findByLabelText(ar.bizSet.prayerMinutes);
    expect(screen.queryByLabelText(ar.bizSet.districtEn)).toBeNull();
    expect(screen.queryByLabelText(ar.bizSet.descriptionEn)).toBeNull();
    expect(screen.queryByText(ar.bizSet.enTextHint)).toBeNull();
    await press(ar.bizSet.save);
    expect(await screen.findByText(ar.bizSet.saved)).toBeTruthy();
    const patch = update.mock.calls[0][1];
    expect(patch).not.toHaveProperty('districtEn');
    expect(patch).not.toHaveProperty('descriptionEn');
    expect(businessId).toBeTruthy();
  });
});
