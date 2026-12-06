import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { Linking } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import type { BusinessDetail } from '@/data/types';
import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';
import { AppError } from '@/lib/errors';
import { getDraft } from '@/state/draft';
import { memoryStorage, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

import { BookingFlow } from './BookingFlow';

const { ids } = SEED;
const HOME_SERVICE = ids.barberFull; // 60 minutes, 60 SAR, offered at home; the barber charges 25 SAR to travel
const SHOP_SERVICE = ids.barberHaircut;
const ADDRESS = 'حي الريان، شارع ١٢، بيت ٤';
const FIRST_HOME_TIME = '١٠:٠٠ ص'; // today: 30 minutes' notice before leaving, 30 minutes' travel
const FIRST_HOME_START = '2026-11-22T07:00:00.000Z';
const progress = (n: string, total: string) => ar.booking.progress.replace('{{n}}', n).replace('{{total}}', total);

async function renderFlow(serviceId = HOME_SERVICE, patch?: (b: BusinessDetail) => BusinessDetail, lang?: 'ar' | 'en') {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  if (patch) {
    const original = backend.getBusiness.bind(backend);
    jest.spyOn(backend, 'getBusiness').mockImplementation(async (id) => patch(await original(id)));
  }
  const create = jest.spyOn(backend, 'createBooking');
  const slots = jest.spyOn(backend, 'slotsOnDate');
  setMockParams({ serviceId, businessId: ids.barber });
  const r = await renderWithProviders(<BookingFlow />, { backend, signedIn: true, lang });
  return { ...r, backend, create, slots };
}

const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const cont = () => press(ar.booking.continue);
const radio = (name: string) => screen.getByRole('radio', { name });

async function toWhere(words: typeof ar | typeof en = ar) {
  const next = () => fireEvent.press(button(words.booking.continue));
  await screen.findByText(words.booking.steps.who);
  await next();
  await screen.findByText(words.booking.steps.staff);
  await next();
  await screen.findByText(words.booking.steps.where);
}
async function atHomeWithAddress() {
  await toWhere();
  await fireEvent.press(radio(ar.booking.whereHome));
  await press(ar.booking.useMyLocation);
  await screen.findByText(ar.booking.locationSet);
  await fireEvent.changeText(screen.getByLabelText(ar.booking.homeAddress), ADDRESS);
}
async function atHomeWithAddressOutside() {
  await toWhere();
  await fireEvent.press(radio(ar.booking.whereHome));
  await fireEvent.changeText(screen.getByLabelText(ar.booking.homeAddress), ADDRESS);
  await press(ar.booking.useMyLocation);
  await screen.findByText(ar.errors.out_of_area);
}
async function firstHomeSlot() {
  await cont();
  await screen.findByText(ar.booking.steps.time);
  await press(ar.booking.today);
  await fireEvent.press(await screen.findByRole('button', { name: FIRST_HOME_TIME }));
  await cont();
  await screen.findByText(ar.booking.steps.confirm);
}

beforeEach(() => {
  jest.restoreAllMocks();
  jest.mocked(Location.requestForegroundPermissionsAsync).mockReset()
    .mockResolvedValue({ status: 'granted', granted: true, canAskAgain: true } as never);
  jest.mocked(Location.getCurrentPositionAsync).mockReset()
    .mockResolvedValue({ coords: { latitude: 26.335, longitude: 43.98 }, timestamp: 0 } as never);
});

test('a service not offered at home books in four steps with no "where" question', async () => {
  const { slots } = await renderFlow(SHOP_SERVICE);
  await screen.findByText(ar.booking.steps.who);
  expect(screen.getByText(progress('١', '٤'))).toBeTruthy();
  await cont();
  await screen.findByText(ar.booking.steps.staff);
  await cont();
  expect(await screen.findByText(ar.booking.steps.time)).toBeTruthy();
  expect(screen.queryByText(ar.booking.steps.where)).toBeNull();
  await press(ar.booking.today);
  await waitFor(() => expect(slots).toHaveBeenCalled());
  expect(slots.mock.calls[0][0]).not.toHaveProperty('atHome');
});

test('a business with home visits off never asks, even for a service marked for home', async () => {
  await renderFlow(HOME_SERVICE, (b) => ({ ...b, homeVisits: false }));
  await screen.findByText(ar.booking.steps.who);
  expect(screen.getByText(progress('١', '٤'))).toBeTruthy();
});

test('home visits on but no business location: never asks (no home time could be found)', async () => {
  await renderFlow(HOME_SERVICE, (b) => ({ ...b, lat: null, lng: null }));
  await screen.findByText(ar.booking.steps.who);
  expect(screen.getByText(progress('١', '٤'))).toBeTruthy();
});

test('a home-visit service asks where after the staff step; at the business is the default and books as before', async () => {
  const { create, slots } = await renderFlow();
  await screen.findByText(ar.booking.steps.who);
  expect(screen.getByText(progress('١', '٥'))).toBeTruthy();
  await toWhere();
  expect(screen.getByText(progress('٣', '٥'))).toBeTruthy();
  expect(radio(ar.booking.whereShop).props.accessibilityState.selected).toBe(true);
  expect(screen.queryByLabelText(ar.booking.homeAddress)).toBeNull();
  await cont();
  await screen.findByText(ar.booking.steps.time);
  await press(ar.booking.today);
  await fireEvent.press(await screen.findByRole('button', { name: '٩:٣٠ ص' }));
  expect(slots.mock.calls[0][0]).not.toHaveProperty('atHome');
  await cont();
  await screen.findByText(ar.booking.steps.confirm);
  expect(screen.queryByText(ar.booking.summary.travelFee)).toBeNull();
  expect(screen.getByText(ar.booking.lateOnBooking.replace('{{hours}}', 'ساعتين'))).toBeTruthy();
  await press(ar.booking.confirm);
  await screen.findByText(ar.booking.doneTitle);
  expect(create).toHaveBeenCalledWith({ serviceId: HOME_SERVICE, start: '2026-11-22T06:30:00.000Z' });
});

test('at home: location only on tap, an address, slots with travel time, the fee and total, and the place is sent', async () => {
  const { create, slots } = await renderFlow();
  await toWhere();
  await fireEvent.press(radio(ar.booking.whereHome));
  expect(screen.getByText(ar.booking.whereHomeFee.replace('{{fee}}', '٢٥ ر.س'))).toBeTruthy();
  expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();

  // Neither the location nor the address yet: Continue explains both and stays.
  await cont();
  expect(screen.getByText(ar.booking.locationNeeded)).toBeTruthy();
  expect(screen.getByText(ar.errors.address_required)).toBeTruthy();
  expect(screen.getByText(ar.booking.steps.where)).toBeTruthy();

  await press(ar.booking.useMyLocation);
  expect(await screen.findByText(ar.booking.locationSet)).toBeTruthy();
  expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
  await fireEvent.changeText(screen.getByLabelText(ar.booking.homeAddress), ADDRESS);
  await firstHomeSlot();
  expect(slots).toHaveBeenCalledWith({ serviceId: HOME_SERVICE, day: '2026-11-22', gender: 'male', atHome: true });

  expect(screen.getByText(ar.booking.atYourHome)).toBeTruthy();
  expect(screen.getByText(ADDRESS)).toBeTruthy();
  expect(screen.getByText(ar.booking.summary.travelFee)).toBeTruthy();
  expect(screen.getByText('٢٥ ر.س')).toBeTruthy();
  expect(screen.getByText('٦٠ ر.س')).toBeTruthy();
  expect(screen.getByText(ar.booking.summary.total)).toBeTruthy();
  expect(screen.getByText('٨٥ ر.س')).toBeTruthy();
  expect(screen.getByText(ar.booking.payAtVisit)).toBeTruthy();
  expect(screen.queryByText(ar.booking.payAtBusiness)).toBeNull();
  // the free window counts from when the staff member leaves
  expect(screen.getByText(ar.booking.lateOnBookingHome.replace('{{hours}}', 'ساعتين'))).toBeTruthy();
  expect(screen.queryByText(ar.booking.lateOnBooking.replace('{{hours}}', 'ساعتين'))).toBeNull();

  await press(ar.booking.confirm);
  expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
  expect(create).toHaveBeenCalledWith({ serviceId: HOME_SERVICE, start: FIRST_HOME_START, home: { lat: 26.335, lng: 43.98, address: ADDRESS } });
  expect(screen.getByText('٨٥ ر.س')).toBeTruthy();
});

// Plan 31: admins can read a booking's location for support and disputes (mig 0038), so the line says so.
test('the privacy line under the address names the support team too, in both languages', async () => {
  await renderFlow();
  await toWhere();
  await fireEvent.press(radio(ar.booking.whereHome));
  expect(screen.getByText('لا يرى موقعك وعنوانك إلا صاحب المنشأة والموظف الذي سيزورك، وفريق دعم Bookly عند الحاجة فقط.')).toBeTruthy();
  expect(en.booking.homePrivacy).toBe("Only the business owner, the team member visiting you and, when needed, Bookly's support team see your location and address.");
});

test('location refused: explained with a way to settings, nothing stored, no way on', async () => {
  jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValueOnce({ status: 'denied', granted: false, canAskAgain: false } as never);
  const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValueOnce(undefined);
  await renderFlow();
  await toWhere();
  await fireEvent.press(radio(ar.booking.whereHome));
  await press(ar.booking.useMyLocation);
  expect(await screen.findByText(ar.booking.locationDenied)).toBeTruthy();
  expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
  expect(getDraft(HOME_SERVICE).home).toMatchObject({ lat: null, lng: null });
  await press(ar.booking.openSettings);
  expect(settings).toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText(ar.booking.homeAddress), ADDRESS);
  await cont();
  expect(screen.getByText(ar.booking.steps.where)).toBeTruthy();
  expect(screen.getByText(ar.booking.locationNeeded)).toBeTruthy();
});

test('a location that cannot be read is explained', async () => {
  jest.mocked(Location.getCurrentPositionAsync).mockRejectedValueOnce(new Error('Location services are disabled'));
  await renderFlow();
  await toWhere();
  await fireEvent.press(radio(ar.booking.whereHome));
  await press(ar.booking.useMyLocation);
  expect(await screen.findByText(ar.booking.locationFailed)).toBeTruthy();
  expect(screen.queryByText(ar.booking.locationSet)).toBeNull();
});

test('out of the area is said as soon as the location is known, before the time step', async () => {
  jest.mocked(Location.getCurrentPositionAsync).mockResolvedValueOnce({ coords: { latitude: 24.71, longitude: 46.67 }, timestamp: 0 } as never);
  const { create, slots } = await renderFlow();
  await atHomeWithAddressOutside();
  expect(screen.getByText(ar.errors.out_of_area)).toBeTruthy();
  expect(screen.queryByText(ar.booking.locationSet)).toBeNull();
  // Continue stays on "where": no time is looked up and nothing is booked.
  await cont();
  expect(screen.getByText(ar.booking.steps.where)).toBeTruthy();
  expect(screen.getAllByText(ar.errors.out_of_area)).toHaveLength(1);
  expect(slots).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
  // A location inside the area clears it and the booking goes on; the address is kept.
  await press(ar.booking.useMyLocation);
  expect(await screen.findByText(ar.booking.locationSet)).toBeTruthy();
  expect(screen.queryByText(ar.errors.out_of_area)).toBeNull();
  expect(getDraft(HOME_SERVICE)).toMatchObject({ where: 'home', home: { lat: 26.335, lng: 43.98, address: ADDRESS } });
  await firstHomeSlot();
});

test('out of the area from the server: back to "where" with the reason, the address kept', async () => {
  const { create } = await renderFlow();
  await atHomeWithAddress();
  await firstHomeSlot();
  create.mockRejectedValueOnce(new AppError('out_of_area'));
  await press(ar.booking.confirm);
  expect(await screen.findByText(ar.errors.out_of_area)).toBeTruthy();
  expect(screen.getByText(ar.booking.steps.where)).toBeTruthy();
  expect(create).toHaveBeenCalledTimes(1);
  expect(getDraft(HOME_SERVICE)).toMatchObject({ where: 'home', home: { address: ADDRESS } });
  expect(screen.getByLabelText(ar.booking.homeAddress).props.value).toBe(ADDRESS);
  // Choosing the business instead clears the reason and the time chosen for a home visit.
  await fireEvent.press(radio(ar.booking.whereShop));
  expect(screen.queryByText(ar.errors.out_of_area)).toBeNull();
  expect(getDraft(HOME_SERVICE).slot).toBeNull();
});

test('a location that takes more than 15 seconds is given up, with a retry', async () => {
  jest.mocked(Location.getCurrentPositionAsync).mockReturnValueOnce(new Promise(() => {}) as never);
  await renderFlow();
  await toWhere();
  await fireEvent.press(radio(ar.booking.whereHome));
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  try {
    await press(ar.booking.useMyLocation);
    await act(async () => { jest.advanceTimersByTime(14_900); });
    expect(screen.queryByText(ar.booking.locationFailed)).toBeNull();
    await act(async () => { jest.advanceTimersByTime(200); });
    expect(screen.getByText(ar.booking.locationFailed)).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
  await press(ar.common.retry);
  expect(await screen.findByText(ar.booking.locationSet)).toBeTruthy();
  expect(screen.queryByText(ar.booking.locationFailed)).toBeNull();
  expect(Location.getCurrentPositionAsync).toHaveBeenCalledTimes(2);
});

test.each(['home_unavailable', 'no_location'] as const)('%s from the server is shown and the time must be chosen again', async (code) => {
  const { create } = await renderFlow();
  await atHomeWithAddress();
  await firstHomeSlot();
  create.mockRejectedValueOnce(new AppError(code));
  await press(ar.booking.confirm);
  expect(await screen.findByText(ar.errors[code])).toBeTruthy();
  expect(screen.getByText(ar.booking.steps.where)).toBeTruthy();
  expect(getDraft(HOME_SERVICE).slot).toBeNull();
});

test('changing the place clears the chosen time', async () => {
  await renderFlow();
  await atHomeWithAddress();
  await firstHomeSlot();
  expect(getDraft(HOME_SERVICE).slot?.start).toBe(FIRST_HOME_START);
  await press(ar.booking.back);
  await press(ar.booking.back);
  await screen.findByText(ar.booking.steps.where);
  await fireEvent.press(radio(ar.booking.whereShop));
  expect(getDraft(HOME_SERVICE)).toMatchObject({ where: 'shop', slot: null });
});

test('a taken-time message stays with the time step, not the place step', async () => {
  const { create } = await renderFlow();
  await atHomeWithAddress();
  await firstHomeSlot();
  create.mockRejectedValueOnce(new AppError('staff_busy'));
  await press(ar.booking.confirm);
  expect(await screen.findByText(ar.errors.staff_busy)).toBeTruthy();
  expect(screen.getByText(ar.booking.steps.time)).toBeTruthy();
  await press(ar.booking.back);
  await screen.findByText(ar.booking.steps.where);
  expect(screen.queryByText(ar.errors.staff_busy)).toBeNull();
});

// Plan 52 (0063): the booking's "at the business" step names the district in English where the business gave it.
describe('the where step names the district (no address)', () => {
  const noAddress = (b: BusinessDetail): BusinessDetail => ({ ...b, address: '', district: 'حي الصفراء', districtEn: 'Al Safra' });
  test('in English, the English district', async () => {
    await renderFlow(HOME_SERVICE, noAddress, 'en');
    await toWhere(en);
    expect(screen.getByText('Al Safra')).toBeTruthy();
    expect(screen.queryByText('حي الصفراء')).toBeNull();
  });
  test('in English with no English district, the Arabic one', async () => {
    await renderFlow(HOME_SERVICE, (b) => ({ ...noAddress(b), districtEn: '' }), 'en');
    await toWhere(en);
    expect(screen.getByText('حي الصفراء')).toBeTruthy();
  });
  test('in Arabic, the Arabic district even when English exists', async () => {
    await renderFlow(HOME_SERVICE, noAddress);
    await toWhere();
    expect(screen.getByText('حي الصفراء')).toBeTruthy();
    expect(screen.queryByText('Al Safra')).toBeNull();
  });
});
