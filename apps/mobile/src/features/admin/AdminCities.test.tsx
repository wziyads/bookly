import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { expectNoAutocorrect, memoryStorage, mockRouter, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

import { AdminCities } from './AdminCities';
import { CityEditor } from './CityEditor';

const newBackend = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });

test('the cities list opens the editor for a new city and for an existing one', async () => {
  await renderWithProviders(<AdminCities />, { signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: new RegExp('بريدة') }));
  expect(mockRouter.push).toHaveBeenCalledWith(expect.stringMatching(/^\/admin\/city\/.+/));
  await fireEvent.press(screen.getByRole('button', { name: ar.admin.city.add }));
  expect(mockRouter.push).toHaveBeenCalledWith('/admin/city/new');
});

async function fill(lat: string, lng: string) {
  await fireEvent.changeText(await screen.findByLabelText(ar.admin.city.nameAr), 'البكيرية');
  await fireEvent.changeText(screen.getByLabelText(ar.admin.city.nameEn), 'Al Bukayriyah');
  await fireEvent.changeText(screen.getByLabelText(ar.admin.city.slug), 'al-bukayriyah');
  await fireEvent.changeText(screen.getByLabelText(ar.admin.city.lat), lat);
  await fireEvent.changeText(screen.getByLabelText(ar.admin.city.lng), lng);
  await fireEvent.press(screen.getByRole('button', { name: ar.admin.city.save }));
}

test('a new city with Arabic digits is saved and listed', async () => {
  setMockParams({ id: 'new' });
  const backend = newBackend();
  const spy = jest.spyOn(backend.admin, 'saveCity');
  await renderWithProviders(<CityEditor />, { backend, signedIn: true });
  await fill('٢٦٫١٤', '٤٣٫٦٦');
  await waitFor(() => expect(spy).toHaveBeenCalledWith({ slug: 'al-bukayriyah', nameAr: 'البكيرية', nameEn: 'Al Bukayriyah', lat: 26.14, lng: 43.66 }));
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect((await backend.listCities()).some((c) => c.nameAr === 'البكيرية')).toBe(true);
});

test('both numbers pasted into one field fill both', async () => {
  setMockParams({ id: 'new' });
  await renderWithProviders(<CityEditor />, { signedIn: true });
  await fireEvent.changeText(await screen.findByLabelText(ar.admin.city.lat), '26.14, 43.66');
  expect(screen.getByLabelText(ar.admin.city.lat).props.value).toBe('26.14');
  expect(screen.getByLabelText(ar.admin.city.lng).props.value).toBe('43.66');
});

test('coordinates outside Saudi Arabia show the error and stay on the form', async () => {
  setMockParams({ id: 'new' });
  await renderWithProviders(<CityEditor />, { signedIn: true });
  await fill('40', '44');
  expect(await screen.findByText(ar.errors.invalid)).toBeTruthy();
  expect(mockRouter.back).not.toHaveBeenCalled();
});

test('a city that is gone gets an admin message', async () => {
  setMockParams({ id: '30000000-0000-4000-8000-c99999999999' });
  await renderWithProviders(<CityEditor />, { signedIn: true });
  expect(await screen.findByText(ar.admin.city.notFound)).toBeTruthy();
});

test("a city's names are not autocorrected", async () => {
  setMockParams({ id: 'new' });
  await renderWithProviders(<CityEditor />, { signedIn: true });
  expectNoAutocorrect(await screen.findByLabelText(ar.admin.city.nameAr));
  expectNoAutocorrect(screen.getByLabelText(ar.admin.city.nameEn));
});

test("an existing city's short English name cannot change: it shows as text, not as a field, and without the typing hint", async () => {
  const backend = newBackend();
  const city = (await backend.listCities())[0];
  setMockParams({ id: city.id });
  await renderWithProviders(<CityEditor />, { backend, signedIn: true });
  expect(await screen.findByText(city.slug)).toBeTruthy();
  expect(screen.getByText(ar.admin.city.slug)).toBeTruthy();
  expect(screen.queryByLabelText(ar.admin.city.slug)).toBeNull();
  expect(screen.queryByText(ar.admin.city.slugHint)).toBeNull();
  // A screen reader reads the name and its value together.
  expect(screen.getByLabelText(`${ar.admin.city.slug}: ${city.slug}`)).toBeTruthy();
});

test('saving an existing city still sends its unchanged short English name', async () => {
  const backend = newBackend();
  const city = (await backend.listCities())[0];
  const spy = jest.spyOn(backend.admin, 'saveCity');
  setMockParams({ id: city.id });
  await renderWithProviders(<CityEditor />, { backend, signedIn: true });
  await fireEvent.changeText(await screen.findByLabelText(ar.admin.city.nameEn), 'Buraidah');
  await fireEvent.press(screen.getByRole('button', { name: ar.admin.city.save }));
  await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ id: city.id, slug: city.slug, nameEn: 'Buraidah' })));
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
});

test("a new city's short English name is a field with its typing hint", async () => {
  setMockParams({ id: 'new' });
  await renderWithProviders(<CityEditor />, { signedIn: true });
  expect((await screen.findByLabelText(ar.admin.city.slug)).props.editable).not.toBe(false);
  expect(screen.getByText(ar.admin.city.slugHint)).toBeTruthy();
});

// Plan 50: the app coming back refetches the list; what the admin is typing must survive changed data.
test('a refetch that brings a changed city does not wipe what is being typed', async () => {
  const backend = newBackend();
  const city = (await backend.listCities())[0];
  setMockParams({ id: city.id });
  const view = await renderWithProviders(<CityEditor />, { backend, signedIn: true });
  const field = await screen.findByLabelText(ar.admin.city.nameEn);
  await fireEvent.changeText(field, 'Typed by the admin');
  await backend.admin.saveCity({ id: city.id, slug: city.slug, nameAr: city.nameAr, nameEn: 'Changed elsewhere', lat: 26.33, lng: 43.97 });
  await view.queryClient.refetchQueries();
  expect(screen.getByLabelText(ar.admin.city.nameEn).props.value).toBe('Typed by the admin');
});

test('a failed refetch keeps the form and what is being typed', async () => {
  const backend = newBackend();
  const city = (await backend.listCities())[0];
  setMockParams({ id: city.id });
  const view = await renderWithProviders(<CityEditor />, { backend, signedIn: true });
  await fireEvent.changeText(await screen.findByLabelText(ar.admin.city.nameEn), 'Typed by the admin');
  jest.spyOn(backend.admin, 'listCities').mockRejectedValue(new AppError('network'));
  await act(async () => { await view.queryClient.refetchQueries(); await new Promise((r) => setTimeout(r, 10)); });
  expect(screen.getByLabelText(ar.admin.city.nameEn).props.value).toBe('Typed by the admin');
  expect(screen.queryByText(ar.errors.network)).toBeNull();
});
