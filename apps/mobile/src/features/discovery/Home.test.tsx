import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { StyleSheet, Text } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { AppError } from '@/lib/errors';
import { ar } from '@/i18n/ar';
import { memoryStorage, mockRouter, renderWithProviders, TEST_NOW } from '@/test/render';
import { useStatusBarOptions } from '@/theme/LightStatusBar';

import { Home } from './Home';

// The demo backend on the tests' clock: on the real one, "available today" depends on the hour the tests run.
function spied() {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const spy = jest.spyOn(backend, 'searchBusinesses');
  return { backend, spy };
}

test('choosing women searches today for women and hides men-only businesses', async () => {
  const { backend, spy } = spied();
  await renderWithProviders(<Home />, { backend });
  await fireEvent.press(await screen.findByText(ar.gender.women));
  expect(await screen.findByText('لمسة عروس للمكياج')).toBeTruthy();
  expect(spy).toHaveBeenCalledWith(expect.objectContaining({ gender: 'female', day: '2026-11-22', limit: 10 }));
  expect(screen.queryByText('صالون الأناقة للرجال')).toBeNull();
});

test('without a gender the section asks for one and never searches with a day', async () => {
  const { backend, spy } = spied();
  await renderWithProviders(<Home />, { backend });
  expect(await screen.findByText(ar.home.pickGender)).toBeTruthy();
  await screen.findByText('حلاق');
  expect(spy.mock.calls.some(([f]) => f.day !== undefined)).toBe(false);
});

test('the profile gender is the starting choice', async () => {
  const { backend, spy } = spied();
  await renderWithProviders(<Home />, { backend, signedIn: true });
  expect(await screen.findByText('صالون الأناقة للرجال')).toBeTruthy();
  expect(spy).toHaveBeenCalledWith(expect.objectContaining({ gender: 'male', day: '2026-11-22' }));
});

test('a category card opens search for that category', async () => {
  await renderWithProviders(<Home />);
  await fireEvent.press(await screen.findByText('سبا'));
  expect(mockRouter.push).toHaveBeenCalledWith('/search?category=spa');
});

test('picking a city narrows the list', async () => {
  const { backend, spy } = spied();
  await renderWithProviders(<Home />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByText('عنيزة'));
  await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ cityId: expect.any(String), day: '2026-11-22' })));
  expect(await screen.findByText(ar.home.noneToday)).toBeTruthy();
});

test('a failure loading cities and categories shows the error, and retry recovers', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const orig = backend.listCategories.bind(backend);
  let fail = true;
  backend.listCategories = async () => { if (fail) throw new AppError('network'); return orig(); };
  await renderWithProviders(<Home />, { backend });
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  expect(screen.getByText(ar.home.availableToday)).toBeTruthy();
  expect(screen.getByText(ar.home.pickGender)).toBeTruthy();
  fail = false;
  await fireEvent.press(screen.getByText(ar.common.retry));
  expect((await screen.findAllByText('سبا')).length).toBeGreaterThan(0);
  expect(screen.queryByText(ar.errors.network)).toBeNull();
});

test('the city chips wait for the cities list, and come once it loads', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const orig = backend.listCities.bind(backend);
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  backend.listCities = async () => { await held; return orig(); };
  await renderWithProviders(<Home />, { backend });
  expect(await screen.findByText(ar.home.availableToday)).toBeTruthy();
  expect(screen.queryByText(ar.city.all)).toBeNull();
  await act(async () => { release(); });
  expect((await screen.findAllByText(ar.city.all)).length).toBeGreaterThan(0);
});

test('the search bar opens search, ready to type', async () => {
  await renderWithProviders(<Home />);
  await fireEvent.press(await screen.findByRole('button', { name: ar.home.search }));
  expect(mockRouter.push).toHaveBeenCalledWith('/search?focus=1');
});

test('a business card shows its earliest free time', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  jest.spyOn(backend, 'nextFreeSlots').mockImplementation(async (ids) => (ids.length ? { [ids[0]]: '2026-11-22T13:00:00Z' } : {}));
  await renderWithProviders(<Home />, { backend, signedIn: true });
  expect(await screen.findByText('اليوم ٤:٠٠ م')).toBeTruthy();
});

test('no badge when there is no free time to show', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  jest.spyOn(backend, 'nextFreeSlots').mockResolvedValue({});
  await renderWithProviders(<Home />, { backend, signedIn: true });
  await screen.findByText('صالون الأناقة للرجال');
  expect(screen.queryByText(/^اليوم /)).toBeNull();
});

test('the greeting uses the customer\'s first name', async () => {
  await renderWithProviders(<Home />, { signedIn: true, profile: { fullName: 'خالد العتيبي', gender: 'male', consentedAt: '2026-11-01T00:00:00Z' } });
  expect(await screen.findByText(ar.home.greetName.replace('{{greeting}}', ar.home.morning).replace('{{name}}', 'خالد'))).toBeTruthy();
});

test('in English the afternoon is "Good afternoon", not "Good evening"; Arabic keeps «مساء الخير» from noon', async () => {
  const at = (iso: string) => () => new Date(iso);
  await renderWithProviders(<Home />, { lang: 'en', now: at('2026-11-22T10:00:00Z') }); // 13:00 Riyadh
  expect(await screen.findByText('Good afternoon')).toBeTruthy();
  await renderWithProviders(<Home />, { lang: 'en', now: at('2026-11-22T15:00:00Z') }); // 18:00 Riyadh
  expect(await screen.findByText('Good evening')).toBeTruthy();
  await renderWithProviders(<Home />, { lang: 'ar', now: at('2026-11-22T10:00:00Z') });
  expect(await screen.findByText(ar.home.evening)).toBeTruthy();
});

test('the greeting changes at noon and at 17:00 Riyadh time', async () => {
  const at = (iso: string) => () => new Date(iso);
  const cases: [string, string][] = [
    ['2026-11-22T08:59:00Z', 'Good morning'], // 11:59
    ['2026-11-22T09:00:00Z', 'Good afternoon'], // 12:00
    ['2026-11-22T13:59:00Z', 'Good afternoon'], // 16:59
    ['2026-11-22T14:00:00Z', 'Good evening'], // 17:00
  ];
  for (const [iso, text] of cases) {
    const { unmount } = await renderWithProviders(<Home />, { lang: 'en', now: at(iso) });
    expect(await screen.findByText(text)).toBeTruthy();
    unmount();
  }
});

test('the earliest free times refresh every minute while Home stays open', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  try {
    const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
    const spy = jest.spyOn(backend, 'nextFreeSlots');
    await renderWithProviders(<Home />, { backend, signedIn: true });
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    await act(async () => { jest.advanceTimersByTime(61_000); });
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
  } finally {
    jest.useRealTimers();
  }
});

test('"see all" is at least 44 points tall and opens today\'s search', async () => {
  await renderWithProviders(<Home />, { signedIn: true });
  const link = await screen.findByRole('link', { name: ar.home.seeAll });
  expect((StyleSheet.flatten(link.props.style).minHeight ?? 0)).toBeGreaterThanOrEqual(44);
  await fireEvent.press(link);
  expect(mockRouter.push).toHaveBeenCalledWith('/search?today=1');
});

// Plan 48: cities and categories fail and retry on their own.
test('a categories failure keeps the city chips, and its retry refetches only categories', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const orig = backend.listCategories.bind(backend);
  let fail = true;
  backend.listCategories = jest.fn(async () => { if (fail) throw new AppError('network'); return orig(); });
  const cities = jest.spyOn(backend, 'listCities');
  await renderWithProviders(<Home />, { backend });
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  expect((await screen.findAllByText(ar.city.all)).length).toBeGreaterThan(0);
  const citiesCalls = cities.mock.calls.length;
  fail = false;
  await fireEvent.press(screen.getByText(ar.common.retry));
  expect((await screen.findAllByText('سبا')).length).toBeGreaterThan(0);
  expect(cities.mock.calls.length).toBe(citiesCalls);
  expect((backend.listCategories as jest.Mock).mock.calls.length).toBe(2);
});

test('a cities failure keeps the categories; the hero shows the error and a retry that brings the chips', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const orig = backend.listCities.bind(backend);
  let fail = true;
  backend.listCities = jest.fn(async () => { if (fail) throw new AppError('network'); return orig(); });
  const categories = jest.spyOn(backend, 'listCategories');
  await renderWithProviders(<Home />, { backend });
  expect((await screen.findAllByText('سبا')).length).toBeGreaterThan(0);
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  expect(screen.queryByText(ar.city.all)).toBeNull();
  const categoriesCalls = categories.mock.calls.length;
  fail = false;
  await fireEvent.press(screen.getByText(ar.common.retry));
  expect((await screen.findAllByText(ar.city.all)).length).toBeGreaterThan(0);
  expect(screen.queryByText(ar.errors.network)).toBeNull();
  expect((backend.listCities as jest.Mock).mock.calls.length).toBe(2);
  expect(categories.mock.calls.length).toBe(categoriesCalls);
});

test('the clock is light over the green header and dark again once the page has scrolled past it', async () => {
  const expoGo = jest.spyOn(jest.requireMock('expo'), 'isRunningInExpoGo').mockReturnValue(false);
  const Clock = () => <Text>{`clock ${useStatusBarOptions().statusBarStyle}`}</Text>;
  await renderWithProviders(<><Clock /><Home /></>);
  const headline = await screen.findByText(ar.home.headline);
  await fireEvent(headline, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 300 } } });
  expect(screen.getByText('clock light')).toBeTruthy();
  await fireEvent.scroll(headline, { nativeEvent: { contentOffset: { y: 200 } } });
  expect(screen.getByText('clock light')).toBeTruthy();
  await fireEvent.scroll(headline, { nativeEvent: { contentOffset: { y: 400 } } });
  expect(screen.getByText('clock auto')).toBeTruthy();
  expoGo.mockRestore();
});
