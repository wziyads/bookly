import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import { ar } from '@/i18n/ar';
import { pickImage } from '@/features/biz/photos/pickImage';
import { getDraft } from '@/state/draft';
import { expectNoAutocorrect, expectRightAbove, memoryStorage, mockRouter, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

import { PetEditor } from './PetEditor';

jest.mock('@/features/biz/photos/pickImage', () => ({ pickImage: jest.fn() }));

const newBackend = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const radio = (name: string) => fireEvent.press(screen.getByRole('radio', { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);

async function open(params: Record<string, string>) {
  const backend = newBackend();
  setMockParams(params);
  const r = await renderWithProviders(<PetEditor />, { backend, signedIn: true });
  return { ...r, backend };
}

test('a new pet needs a name and a size; then it is saved with every detail and the screen goes back', async () => {
  const { backend } = await open({ id: 'new' });
  await screen.findByText(ar.pets.newTitle);
  await press(ar.pets.save);
  expect(screen.getByText(ar.errors.name_required)).toBeTruthy();
  expect(screen.getByText(ar.pets.pickSize)).toBeTruthy();
  expect(mockRouter.back).not.toHaveBeenCalled();

  await type(ar.pets.name, ' مشمش ');
  await press(ar.pets.speciesOf.dog);
  await radio(ar.pets.sizeOf.medium);
  await radio(ar.pets.sexOf.male);
  await type(ar.pets.breed, 'سلوقي');
  await type(ar.pets.birthYear, '٢٠٢٤');
  await type(ar.pets.birthMonth, '٥');
  await type(ar.pets.weight, '١٢٫٥');
  await press(ar.pets.save);
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect((await backend.listPets()).find((p) => p.name === 'مشمش')).toMatchObject({
    species: 'dog', size: 'medium', sex: 'male', breed: 'سلوقي', birthDate: '2024-05-01', weightKg: 12.5,
  });
});

test('a birth month in the future, a month out of range and a weight out of range are refused before saving', async () => {
  const { backend } = await open({ id: 'new' });
  const save = jest.spyOn(backend, 'savePet');
  await screen.findByLabelText(ar.pets.name);
  await type(ar.pets.name, 'مشمش');
  await radio(ar.pets.sizeOf.small);
  await type(ar.pets.birthYear, '2026');
  await type(ar.pets.birthMonth, '12');
  await press(ar.pets.save);
  expect(screen.getByText(ar.pets.birthInvalid)).toBeTruthy();
  await type(ar.pets.birthMonth, '13');
  await press(ar.pets.save);
  expect(screen.getByText(ar.pets.birthInvalid)).toBeTruthy();
  await type(ar.pets.birthMonth, '');
  await press(ar.pets.save);
  expect(screen.getByText(ar.pets.birthInvalid)).toBeTruthy(); // a year needs its month
  await type(ar.pets.birthYear, '');
  await type(ar.pets.weight, '٢٠٠');
  await press(ar.pets.save);
  expect(screen.getByText(ar.pets.weightInvalid)).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});

test("an existing pet: its details are filled in and changed; its photo is added and removed", async () => {
  (pickImage as jest.Mock).mockResolvedValue('file:///lulu.jpg');
  const backend = newBackend();
  await backend.verifyCode('+966500000001', '123456');
  const [lulu] = await backend.listPets();
  setMockParams({ id: lulu.id });
  await renderWithProviders(<PetEditor />, { backend, signedIn: true });
  expect((await screen.findByLabelText(ar.pets.name)).props.value).toBe('لولو');
  expect(screen.getByLabelText(ar.pets.breed).props.value).toBe('شيرازي');
  expect(screen.getByLabelText(ar.pets.birthYear).props.value).toBe('٢٠٢٣');
  expect(screen.getByLabelText(ar.pets.birthMonth).props.value).toBe('٣');
  expect(screen.getByLabelText(ar.pets.weight).props.value).toBe('٤٫٢');
  expect(screen.getByRole('radio', { name: ar.pets.sizeOf.small }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByRole('button', { name: ar.pets.speciesOf.cat }).props.accessibilityState.selected).toBe(true);

  await press(ar.pets.photoAdd);
  await waitFor(async () => expect((await backend.listPets())[0].photoPath).toBe('file:///lulu.jpg'));
  await fireEvent.press(await screen.findByRole('button', { name: ar.pets.photoRemove }));
  await waitFor(async () => expect((await backend.listPets())[0].photoPath).toBeNull());

  await radio(ar.pets.sizeOf.medium);
  await press(ar.pets.save);
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  // Keeps the day of a full birth date it did not change.
  expect((await backend.listPets())[0]).toMatchObject({ size: 'medium', birthDate: '2023-03-10', weightKg: 4.2 });
});

test('deleting a pet asks first, then goes back', async () => {
  const backend = newBackend();
  await backend.verifyCode('+966500000001', '123456');
  const [lulu] = await backend.listPets();
  setMockParams({ id: lulu.id });
  await renderWithProviders(<PetEditor />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.pets.delete }));
  expect(screen.getByText(ar.pets.deleteTitle.replace('{{name}}', 'لولو'))).toBeTruthy();
  await press(ar.pets.deleteConfirm);
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect((await backend.listPets()).map((p) => p.id)).not.toContain(lulu.id);
});

test('a pet added during a booking is chosen for that booking', async () => {
  const service = SEED.ids.petGrooming;
  const { backend } = await open({ id: 'new', forService: service });
  await screen.findByLabelText(ar.pets.name);
  await type(ar.pets.name, 'بندق');
  await radio(ar.pets.sizeOf.large);
  await press(ar.pets.save);
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  const added = (await backend.listPets()).find((p) => p.name === 'بندق')!;
  expect(getDraft(service).petId).toBe(added.id);
});

test('an unknown pet is not found', async () => {
  await open({ id: '32000000-0000-4000-8000-999999999999' });
  expect(await screen.findByText(ar.errors.not_found)).toBeTruthy();
});

test('a Hijri-looking birth year is told to be Gregorian, not just refused', async () => {
  const { backend } = await open({ id: 'new' });
  const save = jest.spyOn(backend, 'savePet');
  await screen.findByLabelText(ar.pets.name);
  await type(ar.pets.name, 'مشمش');
  await radio(ar.pets.sizeOf.small);
  await type(ar.pets.birthYear, '١٤٤٥');
  await type(ar.pets.birthMonth, '٣');
  await press(ar.pets.save);
  expect(screen.getByText(ar.pets.birthHijri)).toBeTruthy();
  expect(screen.queryByText(ar.pets.birthInvalid)).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

test('the wording: «حيوان آخر», the weight in كجم, a Gregorian birth year, and deleting keeps upcoming bookings', async () => {
  const backend = newBackend();
  await backend.verifyCode('+966500000001', '123456');
  const [lulu] = await backend.listPets();
  setMockParams({ id: lulu.id });
  await renderWithProviders(<PetEditor />, { backend, signedIn: true });
  expect(await screen.findByRole('button', { name: 'حيوان آخر' })).toBeTruthy();
  expect(screen.getByLabelText(/كجم/)).toBeTruthy();
  expect(screen.getByLabelText(/ميلادي/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.pets.delete }));
  expect(screen.getByText(/حجوزاته القادمة/)).toBeTruthy();
});

test("the pet's name and breed are not autocorrected", async () => {
  await open({ id: 'new' });
  await screen.findByText(ar.pets.newTitle);
  expectNoAutocorrect(screen.getByLabelText(ar.pets.name));
  expectNoAutocorrect(screen.getByLabelText(ar.pets.breed));
});

test("a field's error goes as soon as that field is changed, not at the next save", async () => {
  await open({ id: 'new' });
  await screen.findByText(ar.pets.newTitle);
  await type(ar.pets.birthYear, '١٤٤٠');
  await type(ar.pets.weight, '٩٩٩');
  await press(ar.pets.save);
  expect(screen.getByText(ar.pets.birthHijri)).toBeTruthy();
  expect(screen.getByText(ar.pets.weightInvalid)).toBeTruthy();
  await type(ar.pets.name, 'مشمش');
  expect(screen.queryByText(ar.errors.name_required)).toBeNull();
  expect(screen.getByText(ar.pets.pickSize)).toBeTruthy(); // another field's error stays
  await radio(ar.pets.sizeOf.small);
  expect(screen.queryByText(ar.pets.pickSize)).toBeNull();
  await type(ar.pets.birthMonth, '٥');
  expect(screen.queryByText(ar.pets.birthHijri)).toBeNull();
  await type(ar.pets.weight, '٤');
  expect(screen.queryByText(ar.pets.weightInvalid)).toBeNull();
});

test('a refused save says right above the button to check the fields above, until they are fixed', async () => {
  await open({ id: 'new' });
  await screen.findByText(ar.pets.newTitle);
  await press(ar.pets.save);
  expectRightAbove(screen.getByText(ar.common.checkAbove), ar.pets.save);
  await type(ar.pets.name, 'مشمش');
  await radio(ar.pets.sizeOf.small);
  expect(screen.queryByText(ar.common.checkAbove)).toBeNull();
});

test('signed out, the screen asks to sign in instead of showing a bare error (Plan 41)', async () => {
  setMockParams({ id: 'new' });
  await renderWithProviders(<PetEditor />, { backend: newBackend() });
  expect(await screen.findByText(ar.pets.signInPrompt)).toBeTruthy();
  await press(ar.bookings.signIn);
  expect(mockRouter.push).toHaveBeenCalledWith('/(auth)/sign-in?returnTo=%2Fpet%2Fnew');
  expect(screen.queryByText(ar.errors.auth_required)).toBeNull();
});
