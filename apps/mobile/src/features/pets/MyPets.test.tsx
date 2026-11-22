import { fireEvent, screen, within } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';
import { memoryStorage, mockRouter, renderWithProviders, TEST_NOW } from '@/test/render';
import { Profile } from '@/features/profile/Profile';

const newBackend = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });

test("Profile lists «حيواناتي» with an Arabic count; a pet opens its editor and «إضافة حيوان» a new one", async () => {
  const backend = newBackend();
  await renderWithProviders(<Profile />, { backend, signedIn: true });
  const section = await screen.findByLabelText(ar.pets.mine);
  expect(within(section).getByText('حيوانان')).toBeTruthy();
  expect(within(section).getByText('لولو')).toBeTruthy();
  expect(within(section).getByText('قطة · صغير · ٣ سنوات و٨ أشهر')).toBeTruthy();
  expect(within(section).getByText('كلب · كبير · ٥ سنوات و٥ أشهر')).toBeTruthy();
  const [lulu] = await backend.listPets();
  await fireEvent.press(within(section).getByRole('button', { name: /لولو/ }));
  expect(mockRouter.push).toHaveBeenLastCalledWith(`/pet/${lulu.id}`);
  await fireEvent.press(within(section).getByRole('button', { name: ar.pets.add }));
  expect(mockRouter.push).toHaveBeenLastCalledWith('/pet/new');
});

test('no pets yet: a short line and the add button, in English', async () => {
  const backend = newBackend();
  await backend.verifyCode('+966500000001', '123456');
  for (const p of await backend.listPets()) await backend.deletePet(p.id);
  await renderWithProviders(<Profile />, { backend, signedIn: true, lang: 'en' });
  const section = await screen.findByLabelText(en.pets.mine);
  expect(within(section).getByText(en.pets.none)).toBeTruthy();
  expect(within(section).getByRole('button', { name: en.pets.add })).toBeTruthy();
});
