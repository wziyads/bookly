import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { useState } from 'react';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ids } from '@/data/demo/seed';
import type { BusinessSummary, DistrictOption } from '@/data/types';
import { AppError } from '@/lib/errors';
import { ar } from '@/i18n/ar';
import { mockRouter, renderWithProviders, setMockFocused, setMockParams } from '@/test/render';

import { Search } from './Search';

const openFilters = async () => fireEvent.press(await screen.findByLabelText(ar.search.filters));

test('typing Arabic-Indic digits as the maximum price searches with a number', async () => {
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  await openFilters();
  await fireEvent.changeText(screen.getByLabelText(ar.search.maxPrice), '٢٠٠');
  await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ maxPrice: 200 })));
  await fireEvent.changeText(screen.getByLabelText(ar.search.maxPrice), '٢٠x٠ ر.س');
  expect(screen.getByLabelText(ar.search.maxPrice).props.value).toBe('٢٠٠');
});

test('the category from the route is applied', async () => {
  setMockParams({ category: 'spa' });
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  expect(await screen.findByText('سبا الواحة')).toBeTruthy();
  expect(screen.queryByText('صالون الأناقة للرجال')).toBeNull();
  expect(spy).toHaveBeenCalledWith(expect.objectContaining({ category: 'spa', limit: 20, offset: 0 }));
});

test('load more appends the next page', async () => {
  const backend = createDemoBackend();
  const row = (n: number): BusinessSummary => ({ id: `b${n}`, nameAr: `منشأة ${n}`, nameEn: '', categorySlug: 'barber', cityId: 'c', district: 'حي', districtEn: '', serves: 'men', minPrice: 10, hasFemaleStaff: false, coverPath: null });
  const spy = jest.fn(async (f: { offset?: number; limit?: number }) =>
    Array.from({ length: 45 }, (_, i) => row(i)).slice(f.offset ?? 0, (f.offset ?? 0) + (f.limit ?? 20)));
  backend.searchBusinesses = spy;
  await renderWithProviders(<Search />, { backend });
  await screen.findByText('منشأة 0');
  await fireEvent.press(screen.getByText(ar.search.loadMore));
  expect(await screen.findByText('منشأة 39')).toBeTruthy();
  expect(screen.getByText('منشأة 0')).toBeTruthy();
  expect(spy).toHaveBeenCalledWith(expect.objectContaining({ offset: 20 }));
});

test.each([[1, 'نتيجة واحدة'], [2, 'نتيجتان'], [3, '٣ نتائج'], [11, '١١ نتيجة']])('an exact count of %i reads «%s»', async (n, text) => {
  const backend = createDemoBackend();
  const row = (i: number): BusinessSummary => ({ id: `b${i}`, nameAr: `منشأة ${i}`, nameEn: '', categorySlug: 'barber', cityId: 'c', district: 'حي', districtEn: '', serves: 'men', minPrice: 10, hasFemaleStaff: false, coverPath: null });
  backend.searchBusinesses = jest.fn(async () => Array.from({ length: n }, (_, i) => row(i)));
  await renderWithProviders(<Search />, { backend });
  expect(await screen.findByText(text)).toBeTruthy();
});

test('a failed load more keeps the list and retries the same page', async () => {
  const backend = createDemoBackend();
  const row = (n: number): BusinessSummary => ({ id: `b${n}`, nameAr: `منشأة ${n}`, nameEn: '', categorySlug: 'barber', cityId: 'c', district: 'حي', districtEn: '', serves: 'men', minPrice: 10, hasFemaleStaff: false, coverPath: null });
  let failSecond = true;
  const spy = jest.fn(async (f: { offset?: number; limit?: number }) => {
    if (f.offset === 20 && failSecond) throw new AppError('network');
    return Array.from({ length: 30 }, (_, i) => row(i)).slice(f.offset ?? 0, (f.offset ?? 0) + (f.limit ?? 20));
  });
  backend.searchBusinesses = spy;
  await renderWithProviders(<Search />, { backend });
  await screen.findByText('منشأة 0');
  await fireEvent.press(screen.getByText(ar.search.loadMore));
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  expect(screen.getByText('منشأة 0')).toBeTruthy();
  expect(screen.getByText('منشأة 19')).toBeTruthy();
  failSecond = false;
  await fireEvent.press(screen.getByText(ar.common.retry));
  expect(await screen.findByText('منشأة 29')).toBeTruthy();
  expect(spy.mock.calls.filter(([f]) => f.offset === 20).length).toBe(2);
  expect(screen.queryByText(ar.errors.network)).toBeNull();
});

test('an unknown category from the route is ignored', async () => {
  setMockParams({ category: 'nonsense' });
  const backend = createDemoBackend();
  await renderWithProviders(<Search />, { backend });
  expect(await screen.findByText('سبا الواحة')).toBeTruthy();
  expect(screen.getByText('صالون الأناقة للرجال')).toBeTruthy();
});

test('a price of 0 means no maximum', async () => {
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  await openFilters();
  await fireEvent.changeText(screen.getByLabelText(ar.search.maxPrice), '0');
  await new Promise((r) => setTimeout(r, 500));
  expect(spy.mock.calls.every(([f]) => f.maxPrice === undefined)).toBe(true);
});

test('the total is not claimed while more pages exist', async () => {
  const backend = createDemoBackend();
  const row = (n: number): BusinessSummary => ({ id: `b${n}`, nameAr: `منشأة ${n}`, nameEn: '', categorySlug: 'barber', cityId: 'c', district: 'حي', districtEn: '', serves: 'men', minPrice: 10, hasFemaleStaff: false, coverPath: null });
  backend.searchBusinesses = async (f) => Array.from({ length: 25 }, (_, i) => row(i)).slice(f.offset ?? 0, (f.offset ?? 0) + (f.limit ?? 20));
  await renderWithProviders(<Search />, { backend });
  expect(await screen.findByText('٢٠+ نتيجة')).toBeTruthy();
});

test('a network failure shows the error and retry searches again', async () => {
  const backend = createDemoBackend();
  const spy = jest.fn().mockRejectedValue(new AppError('network'));
  backend.searchBusinesses = spy;
  await renderWithProviders(<Search />, { backend });
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  const calls = spy.mock.calls.length;
  await fireEvent.press(screen.getByText(ar.common.retry));
  await waitFor(() => expect(spy.mock.calls.length).toBeGreaterThan(calls));
});

test('a day without a gender asks for men or women instead of searching', async () => {
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  await openFilters();
  const chips = screen.getAllByText(ar.search.today);
  await fireEvent.press(chips[chips.length - 1]);
  expect((await screen.findAllByText(ar.search.genderRequired)).length).toBeGreaterThan(0);
  expect(spy.mock.calls.every(([f]) => f.day === undefined)).toBe(true);
  await fireEvent.press(within(screen.getByLabelText(ar.search.filtersTitle)).getByText(ar.gender.men));
  await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ gender: 'male', day: '2026-11-22' })));
});

test('no matches shows the empty state, and clear filters restores the list', async () => {
  const backend = createDemoBackend();
  await renderWithProviders(<Search />, { backend });
  await openFilters();
  await fireEvent.changeText(screen.getByLabelText(ar.search.maxPrice), '5');
  expect(await screen.findByText(ar.search.emptyTitle)).toBeTruthy();
  await fireEvent.press(screen.getByText(ar.search.done));
  await fireEvent.press(screen.getByText(ar.search.clear));
  expect(await screen.findByText('صالون الأناقة للرجال')).toBeTruthy();
});

test('a card opens the business', async () => {
  await renderWithProviders(<Search />);
  await fireEvent.press(await screen.findByText('سبا الواحة'));
  expect(mockRouter.push).toHaveBeenCalledWith(expect.stringMatching(/^\/business\//));
});

test('typing a name searches by name after a short pause', async () => {
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  await fireEvent.changeText(await screen.findByLabelText(ar.search.byName), 'اناقه');
  await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ query: 'اناقه' })));
  expect(await screen.findByText('صالون الأناقة للرجال')).toBeTruthy();
  await waitFor(() => expect(screen.queryByText('سبا الواحة')).toBeNull());
});

test('opened from the Home search bar, the name field is focused', async () => {
  setMockParams({ focus: '1' });
  await renderWithProviders(<Search />);
  expect((await screen.findByLabelText(ar.search.byName)).props.autoFocus).toBe(true);
});

test('earliest free times are fetched per page, so loading more does not refetch or drop the first page', async () => {
  const backend = createDemoBackend();
  const row = (n: number): BusinessSummary => ({ id: `b${n}`, nameAr: `منشأة ${n}`, nameEn: '', categorySlug: 'barber', cityId: 'c', district: 'حي', districtEn: '', serves: 'men', minPrice: 10, hasFemaleStaff: false, coverPath: null });
  backend.searchBusinesses = jest.fn(async (f: { offset?: number; limit?: number }) =>
    Array.from({ length: 70 }, (_, i) => row(i)).slice(f.offset ?? 0, (f.offset ?? 0) + (f.limit ?? 20)));
  const free = jest.spyOn(backend, 'nextFreeSlots').mockImplementation(async (ids) => Object.fromEntries(ids.map((id) => [id, '2026-11-22T13:00:00Z'])));
  await renderWithProviders(<Search />, { backend, signedIn: true });
  await screen.findByText('منشأة 0');
  for (let i = 0; i < 3; i++) {
    await fireEvent.press(await screen.findByText(ar.search.loadMore));
    await screen.findByText(`منشأة ${20 * (i + 2) - 1 > 69 ? 69 : 20 * (i + 2) - 1}`);
  }
  await waitFor(() => expect(screen.getAllByText('اليوم ٤:٠٠ م')).toHaveLength(70));
  expect(Math.max(...free.mock.calls.map(([ids]) => ids.length))).toBeLessThanOrEqual(20);
  expect(free.mock.calls.filter(([ids]) => ids.includes('b0'))).toHaveLength(1);
}, 20_000); // 70 rows over four pages: about 0.5 s alone, but it has passed the 5 s default when the whole suite runs on a busy machine

test('while a new name search loads, the current results stay on screen', async () => {
  const backend = createDemoBackend();
  const real = backend.searchBusinesses.bind(backend);
  let hold = false;
  backend.searchBusinesses = jest.fn((f) => (hold ? new Promise<never>(() => {}) : real(f)));
  await renderWithProviders(<Search />, { backend });
  await screen.findByText('صالون الأناقة للرجال');
  hold = true;
  await fireEvent.changeText(screen.getByLabelText(ar.search.byName), 'سبا');
  await waitFor(() => expect(backend.searchBusinesses).toHaveBeenCalledWith(expect.objectContaining({ query: 'سبا' })));
  expect(screen.getByText('صالون الأناقة للرجال')).toBeTruthy();
});

test('there is a visible way back', async () => {
  await renderWithProviders(<Search />);
  await fireEvent.press(await screen.findByRole('button', { name: ar.search.back }));
  expect(mockRouter.back).toHaveBeenCalled();
});

test('opened with nothing to go back to, back goes Home', async () => {
  mockRouter.canGoBack.mockReturnValue(false);
  await renderWithProviders(<Search />);
  await fireEvent.press(await screen.findByRole('button', { name: ar.search.back }));
  expect(mockRouter.replace).toHaveBeenCalledWith('/');
});

// Plan 18: venues are booked months ahead for an event, so their date search needs no gender and runs a year ahead.
test('venues: a date needs no gender and can be a year ahead; a day the others do not offer goes with the venues', async () => {
  setMockParams({ category: 'venue' });
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  await openFilters();
  const sheet = within(screen.getByLabelText(ar.search.filtersTitle));
  // A month calendar from tomorrow to a year ahead, in place of the fortnight of chips.
  expect(sheet.queryByText(ar.search.tomorrow)).toBeNull();
  expect(sheet.getByTestId('day-2026-11-22').props.accessibilityState.disabled).toBe(true);
  for (let i = 0; i < 12; i++) await fireEvent.press(sheet.getByRole('button', { name: ar.venue.nextMonth }));
  expect(sheet.getByRole('button', { name: ar.venue.nextMonth }).props.accessibilityState.disabled).toBe(true);
  expect(sheet.getByTestId('day-2027-11-23').props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(sheet.getByTestId('day-2027-11-22'));
  await waitFor(() => expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ category: 'venue', day: '2027-11-22', gender: undefined })));
  expect(screen.queryByText(ar.search.genderRequired)).toBeNull();
  // Back to every category: the far day is not one of theirs, so it is dropped rather than asking for a gender.
  await fireEvent.press(sheet.getByText(ar.search.allCategories));
  await waitFor(() => expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ category: undefined, day: undefined })));
  expect(screen.queryByText(ar.search.genderRequired)).toBeNull();
  expect(sheet.getByText(ar.search.tomorrow)).toBeTruthy();
});

// Plan 31: a venue is booked from tomorrow, so «available today» does not hold today for venues; it searches every day.
test('opened for venues with today=1, today is not held: venues are searched without a day', async () => {
  setMockParams({ category: 'venue', today: '1' });
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ category: 'venue' })));
  expect(spy.mock.calls.every(([f]) => f.day === undefined)).toBe(true);
  await openFilters();
  const sheet = within(screen.getByLabelText(ar.search.filtersTitle));
  expect(sheet.getByRole('button', { name: ar.search.anyDay }).props.accessibilityState.selected).toBe(true);
  expect(sheet.getByTestId('day-2026-11-22').props.accessibilityState.selected).toBeFalsy();
});

test('venues: the day chosen for another category stays when it is a venue day too', async () => {
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  await openFilters();
  const sheet = within(screen.getByLabelText(ar.search.filtersTitle));
  await fireEvent.press(sheet.getByText(ar.search.tomorrow));
  await fireEvent.press(sheet.getByText('قاعات واستراحات'));
  await waitFor(() => expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ category: 'venue', day: '2026-11-23' })));
  expect(sheet.getByTestId('day-2026-11-23').props.accessibilityState.selected).toBe(true);
});

/** The demo seed's Unaizah (seed.ts: id('c', 2)). */
const UNAIZAH = ids.unaizah;
const lastCall = (spy: jest.SpyInstance) => spy.mock.calls[spy.mock.calls.length - 1][0];
const pickCity = async (name: string) => fireEvent.press(within(screen.getByLabelText(ar.city.label)).getByText(name));

const pickDistrict = async (name: string) => fireEvent.press(within(await screen.findByLabelText(ar.search.district)).getByText(name));

test('the rating chip searches with a minimum', async () => {
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  await openFilters();
  await fireEvent.press(screen.getByText('٤٫٥ فأكثر'));
  await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ minRating: 4.5 })));
  expect(screen.getByText('٤ فأكثر')).toBeTruthy();
});

test('home visits only searches with homeVisit', async () => {
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  await openFilters();
  await fireEvent(screen.getByLabelText(ar.search.homeVisit), 'valueChange', true);
  await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ homeVisit: true })));
});

test('a category without home visits turns the switch off', async () => {
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  await openFilters();
  await fireEvent(screen.getByLabelText(ar.search.homeVisit), 'valueChange', true);
  await waitFor(() => expect(lastCall(spy).homeVisit).toBe(true));
  await fireEvent.press(within(screen.getByLabelText(ar.search.category)).getByText('سبا'));
  await waitFor(() => expect(lastCall(spy)).toEqual(expect.objectContaining({ category: 'spa' })));
  expect(screen.queryByLabelText(ar.search.homeVisit)).toBeNull();
  expect(lastCall(spy).homeVisit).toBeUndefined();
});

test('district chips appear once a city is chosen', async () => {
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  await openFilters();
  expect(screen.queryByText(ar.search.allDistricts)).toBeNull();
  await pickCity('بريدة');
  await pickDistrict('حي الصفراء');
  expect(screen.getByText(ar.search.allDistricts)).toBeTruthy();
  await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ district: 'حي الصفراء' })));
});

test('changing the city clears the district', async () => {
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  await openFilters();
  await pickCity('بريدة');
  await pickDistrict('حي الصفراء');
  await waitFor(() => expect(lastCall(spy).district).toBe('حي الصفراء'));
  await pickCity('عنيزة');
  await waitFor(() => expect(lastCall(spy)).toEqual(expect.objectContaining({ cityId: UNAIZAH })));
  await waitFor(() => expect(lastCall(spy).district).toBeUndefined());
});

test('a city change never searches the new city with the old city\'s district (Plan 29)', async () => {
  const backend = createDemoBackend();
  // The new city has a district of the same name, so a stale choice would also look chosen there.
  const districtsOf = backend.searchDistricts.bind(backend);
  jest.spyOn(backend, 'searchDistricts').mockImplementation(async (cityId) => (cityId === UNAIZAH ? [{ district: 'حي الصفراء', districtEn: '' }, { district: 'حي الضباط', districtEn: '' }] : districtsOf(cityId)));
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  await openFilters();
  await pickCity('بريدة');
  await pickDistrict('حي الصفراء');
  await waitFor(() => expect(lastCall(spy).district).toBe('حي الصفراء'));
  await pickCity('عنيزة');
  await waitFor(() => expect(lastCall(spy)).toEqual(expect.objectContaining({ cityId: UNAIZAH })));
  await screen.findByText('حي الضباط');
  for (const [f] of spy.mock.calls) if (f.cityId === UNAIZAH) expect(f.district).toBeUndefined();
  // The sheet shows every district of the new city, none of them chosen.
  const row = within(screen.getByLabelText(ar.search.district));
  expect(row.getByRole('button', { name: ar.search.allDistricts }).props.accessibilityState.selected).toBe(true);
  expect(row.getByRole('button', { name: 'حي الصفراء' }).props.accessibilityState.selected).toBe(false);
});

test.each([['fails', () => Promise.reject(new AppError('not_supported'))], ['has none', () => Promise.resolve([] as DistrictOption[])]])(
  'no district row when the city\'s district list %s',
  async (_name, answer) => {
    const backend = createDemoBackend();
    jest.spyOn(backend, 'searchDistricts').mockImplementation(answer);
    const spy = jest.spyOn(backend, 'searchBusinesses');
    await renderWithProviders(<Search />, { backend });
    await openFilters();
    await pickCity('بريدة');
    await waitFor(() => expect(backend.searchDistricts).toHaveBeenCalled());
    await waitFor(() => expect(lastCall(spy).cityId).toBeDefined());
    expect(screen.queryByText(ar.search.allDistricts)).toBeNull();
    expect(screen.queryByLabelText(ar.search.district)).toBeNull();
    for (const [f] of spy.mock.calls) expect(f.district).toBeUndefined();
  },
);

test('clear resets the new filters', async () => {
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  await openFilters();
  await pickCity('بريدة');
  await pickDistrict('حي الصفراء');
  await fireEvent.press(screen.getByText('٤ فأكثر'));
  await fireEvent(screen.getByLabelText(ar.search.homeVisit), 'valueChange', true);
  await waitFor(() => expect(lastCall(spy)).toEqual(expect.objectContaining({ district: 'حي الصفراء', minRating: 4, homeVisit: true })));
  await fireEvent.press(screen.getByText(ar.search.clear));
  await waitFor(() => {
    const f = lastCall(spy);
    expect(f.district).toBeUndefined();
    expect(f.minRating).toBeUndefined();
    expect(f.homeVisit).toBeUndefined();
  });
});

test('a q link opens with the name typed and searched', async () => {
  setMockParams({ q: '  صالون  ' });
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  expect((await screen.findByLabelText(ar.search.byName)).props.value).toBe('صالون');
  await waitFor(() => expect(spy).toHaveBeenCalled());
  expect(spy.mock.calls[0][0]).toEqual(expect.objectContaining({ query: 'صالون' }));
});

test('a blank q is ignored', async () => {
  setMockParams({ q: '   ' });
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  expect((await screen.findByLabelText(ar.search.byName)).props.value).toBe('');
  await waitFor(() => expect(spy).toHaveBeenCalled());
  expect(spy.mock.calls[0][0].query).toBeUndefined();
});

test('a long q is cut to 100 characters', async () => {
  setMockParams({ q: 'ب'.repeat(300) });
  await renderWithProviders(<Search />);
  expect((await screen.findByLabelText(ar.search.byName)).props.value).toHaveLength(100);
});

test('clear filters also clears a name from the link', async () => {
  setMockParams({ q: 'ءءءءء' });
  await renderWithProviders(<Search />);
  await screen.findByText(ar.search.emptyTitle);
  await fireEvent.press(screen.getByText(ar.search.clear));
  await waitFor(() => expect(screen.getByLabelText(ar.search.byName).props.value).toBe(''));
});

// Plan 48: a link that arrives while Search is already open is applied; the customer's own typing is not overwritten.
describe('a q link while Search is open', () => {
  let bump = () => {};
  function Harness() {
    const [, set] = useState(0);
    bump = () => set((n) => n + 1);
    return <Search />;
  }
  const relink = async (q: unknown) => { await act(async () => { setMockParams({ q } as never); bump(); }); };

  test('a new q searches it', async () => {
    setMockParams({ q: 'قص' });
    const backend = createDemoBackend();
    const spy = jest.spyOn(backend, 'searchBusinesses');
    await renderWithProviders(<Harness />, { backend });
    expect((await screen.findByLabelText(ar.search.byName)).props.value).toBe('قص');
    await relink('صبغة');
    expect(screen.getByLabelText(ar.search.byName).props.value).toBe('صبغة');
    await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ query: 'صبغة' })));
  });

  test('the same q again keeps the customers typing', async () => {
    setMockParams({ q: 'قص' });
    await renderWithProviders(<Harness />);
    await fireEvent.changeText(await screen.findByLabelText(ar.search.byName), 'قصة');
    await relink('قص');
    expect(screen.getByLabelText(ar.search.byName).props.value).toBe('قصة');
  });

  test('a blank or non-text q changes nothing', async () => {
    setMockParams({ q: 'قص' });
    await renderWithProviders(<Harness />);
    await fireEvent.changeText(await screen.findByLabelText(ar.search.byName), 'قصة');
    await relink(' ');
    expect(screen.getByLabelText(ar.search.byName).props.value).toBe('قصة');
    await relink(['a', 'b']);
    expect(screen.getByLabelText(ar.search.byName).props.value).toBe('قصة');
  });
});

test('the filter sheet steps aside while another page is in front', async () => {
  await renderWithProviders(<Search />);
  await openFilters();
  expect(screen.getByText(ar.search.filtersTitle)).toBeTruthy();
  await act(async () => setMockFocused(false));
  expect(screen.queryByText(ar.search.filtersTitle)).toBeNull();
});
