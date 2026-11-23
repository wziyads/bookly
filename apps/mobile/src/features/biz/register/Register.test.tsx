import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { expectNoAutocorrect, expectRightAbove, memoryStorage, mockRouter, renderWithProviders, TEST_NOW } from '@/test/render';

import { Register } from './Register';

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

async function open() {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const r = await renderWithProviders(<Register />, { backend, signedIn: true });
  await screen.findByRole('button', { name: 'حلاق' });
  return { ...r, backend, register: jest.spyOn(backend.biz, 'registerBusiness') };
}
async function fill(cr = '١٠١٠ ١٢٣ ٤٥٦') {
  await fireEvent.changeText(screen.getByLabelText(ar.biz.reg.nameAr), 'صالون الأمل');
  await press('حلاق');
  await press('بريدة');
  await press(ar.biz.reg.servesMen);
  await fireEvent.changeText(screen.getByLabelText(ar.biz.reg.cr), cr);
}

test('registers with Arabic digits and spaces in the CR, then opens business mode', async () => {
  const { backend, register } = await open();
  await fill();
  await press(ar.biz.reg.submit);
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/calendar'));
  expect(register).toHaveBeenCalledWith(expect.objectContaining({ nameAr: 'صالون الأمل', crNumber: '1010123456', serves: 'men', categorySlug: 'barber' }));
  const [mine] = await backend.biz.myBusinesses();
  expect((await backend.biz.listServices(mine.id)).map((s) => s.nameEn)).toEqual(['Haircut', 'Beard trim', 'Haircut and beard', 'Kids haircut']);
  expect(JSON.parse((await AsyncStorage.getItem('mode'))!).businessId).toBe(mine.id);
});

test('a short CR is refused under its field before anything is sent', async () => {
  const { register } = await open();
  await fill('123');
  await press(ar.biz.reg.submit);
  expect(await screen.findByText(ar.errors.bad_cr)).toBeTruthy();
  expect(register).not.toHaveBeenCalled();
});

test('the Arabic name, category, city and who you serve are required', async () => {
  const { register } = await open();
  await press(ar.biz.reg.submit);
  expect(await screen.findByText(ar.errors.name_required)).toBeTruthy();
  expect(screen.getByText(ar.biz.reg.categoryRequired)).toBeTruthy();
  expect(screen.getByText(ar.biz.reg.cityRequired)).toBeTruthy();
  expect(screen.getByText(ar.biz.reg.servesRequired)).toBeTruthy();
  expect(register).not.toHaveBeenCalled();
});

test('a bad phone is shown under the phone field', async () => {
  await open();
  await fill();
  await fireEvent.changeText(screen.getByLabelText(ar.biz.reg.phone), '12');
  await press(ar.biz.reg.submit);
  expect(await screen.findByText(ar.errors.invalid_phone)).toBeTruthy();
});

test('a new barber with no services gets the common ones in the men\'s section', async () => {
  const { backend } = await open();
  jest.spyOn(backend.biz, 'listServices').mockResolvedValueOnce([]);
  const save = jest.spyOn(backend.biz, 'saveService');
  await fill();
  await press(ar.biz.reg.submit);
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/calendar'));
  expect(save).toHaveBeenCalledTimes(4);
  const [mine] = await backend.biz.myBusinesses();
  const men = (await backend.biz.getSettings(mine.id)).sections.find((s) => s.gender === 'male')!.id;
  expect(save.mock.calls.every(([, input]) => input.sectionId === men && input.staffIds.length === 0)).toBe(true);
});

test('turning the presets off adds no services', async () => {
  const { backend } = await open();
  jest.spyOn(backend.biz, 'listServices').mockResolvedValueOnce([]);
  const save = jest.spyOn(backend.biz, 'saveService');
  await fill();
  await fireEvent(screen.getByRole('switch', { name: ar.biz.reg.presets }), 'valueChange', false);
  await press(ar.biz.reg.submit);
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/calendar'));
  expect(save).not.toHaveBeenCalled();
});

test('the business names, the CR and the licence are not autocorrected; the address is left to the keyboard', async () => {
  await open();
  expectNoAutocorrect(screen.getByLabelText(ar.biz.reg.nameAr));
  expectNoAutocorrect(screen.getByLabelText(ar.biz.reg.nameEn));
  expectNoAutocorrect(screen.getByLabelText(ar.biz.reg.cr));
  expect(screen.getByLabelText(ar.biz.reg.address).props.autoCorrect).toBeUndefined();
  await press('عيادة بيطرية وتجميل');
  expectNoAutocorrect(screen.getByLabelText(ar.biz.reg.licence));
});

test("a field's error goes as soon as that field is changed, not at the next press of Register", async () => {
  await open();
  await press(ar.biz.reg.submit);
  expect(await screen.findByText(ar.errors.name_required)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(ar.biz.reg.nameAr), 'صالون الأمل');
  expect(screen.queryByText(ar.errors.name_required)).toBeNull();
  expect(screen.getByText(ar.biz.reg.categoryRequired)).toBeTruthy(); // another field's error stays
  await press('حلاق');
  expect(screen.queryByText(ar.biz.reg.categoryRequired)).toBeNull();
  await press('بريدة');
  expect(screen.queryByText(ar.biz.reg.cityRequired)).toBeNull();
  await press(ar.biz.reg.servesMen);
  expect(screen.queryByText(ar.biz.reg.servesRequired)).toBeNull();
  expect(screen.getByText(ar.errors.bad_cr)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(ar.biz.reg.cr), '1');
  expect(screen.queryByText(ar.errors.bad_cr)).toBeNull();
  await fireEvent.changeText(screen.getByLabelText(ar.biz.reg.phone), '12');
  await press(ar.biz.reg.submit);
  expect(await screen.findByText(ar.errors.invalid_phone)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(ar.biz.reg.phone), '05');
  expect(screen.queryByText(ar.errors.invalid_phone)).toBeNull();
});

test('Back is first on the screen: it goes back, or to the profile when there is nothing to go back to', async () => {
  await open();
  expect(screen.getAllByRole('button')[0].props.accessibilityLabel).toBe(ar.biz.reg.back);
  await press(ar.biz.reg.back);
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  mockRouter.canGoBack.mockReturnValue(false);
  await press(ar.biz.reg.back);
  expect(mockRouter.replace).toHaveBeenCalledWith('/profile');
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

test('a refused Register says right above the button to check the fields above (they may be off screen), until they are fixed', async () => {
  await open();
  expect(screen.queryByText(ar.common.checkAbove)).toBeNull();
  await press(ar.biz.reg.submit);
  expectRightAbove(await screen.findByText(ar.common.checkAbove), ar.biz.reg.submit);
  await fill();
  expect(screen.queryByText(ar.common.checkAbove)).toBeNull();
});
