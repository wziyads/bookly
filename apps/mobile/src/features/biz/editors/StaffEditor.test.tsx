import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { businessSetup } from '@/test/biz';
import { expectNoAutocorrect, expectRightAbove, mockRouter, setMockParams } from '@/test/render';

import { BizGate } from '../BizGate';
import { StaffEditor } from './StaffEditor';

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

test('a new team member is saved with their services; gender follows the section', async () => {
  const { backend, businessId, render } = await businessSetup();
  setMockParams({ id: 'new' });
  await render(<BizGate><StaffEditor /></BizGate>);
  await fireEvent.changeText(await screen.findByLabelText(ar.bizEd.staffName), 'عبدالله');
  expect(screen.getByText(ar.bizEd.staffGender.replace('{{gender}}', ar.bizEd.male))).toBeTruthy();
  await press('قص شعر');
  await press(ar.bizEd.save);
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  const saved = (await backend.biz.listStaff(businessId)).find((m) => m.name === 'عبدالله')!;
  const haircut = (await backend.biz.listServices(businessId)).find((s) => s.nameAr === 'قص شعر')!;
  expect(saved).toMatchObject({ gender: 'male', serviceIds: [haircut.id] });
});

test('a bad mobile number is shown under the phone field', async () => {
  const { render } = await businessSetup();
  setMockParams({ id: 'new' });
  await render(<BizGate><StaffEditor /></BizGate>);
  await fireEvent.changeText(await screen.findByLabelText(ar.bizEd.staffName), 'عبدالله');
  await fireEvent.changeText(screen.getByLabelText(ar.bizEd.staffPhone), '12');
  await press(ar.bizEd.save);
  expect(await screen.findByText(ar.errors.invalid_phone)).toBeTruthy();
});

test('for a linked team member the photo switch cannot be turned on by the owner', async () => {
  const { backend, businessId, render } = await businessSetup();
  const [m] = await backend.biz.listStaff(businessId);
  jest.spyOn(backend.biz, 'listStaff').mockResolvedValue([{ ...m, linked: true, showPhoto: false }]);
  setMockParams({ id: m.id });
  await render(<BizGate><StaffEditor /></BizGate>);
  const sw = await screen.findByRole('switch', { name: ar.bizEd.showPhoto });
  expect(sw.props.disabled).toBe(true);
  expect(screen.getByText(ar.bizEd.photoOnlyThem.replace('{{name}}', m.name))).toBeTruthy();
  expect(screen.getByText(ar.bizEd.linked)).toBeTruthy();
});

test('deactivating someone with upcoming bookings says how many need attention', async () => {
  const { backend, businessId, render } = await businessSetup();
  const [m] = await backend.biz.listStaff(businessId); // has the sample booking coming up
  setMockParams({ id: m.id });
  await render(<BizGate><StaffEditor /></BizGate>);
  await screen.findByRole('button', { name: ar.bizEd.deactivate });
  await press(ar.bizEd.deactivate);
  expect(await screen.findByText(ar.bizEd.affected.one)).toBeTruthy();
  await press(ar.bizEd.showAffected);
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/calendar', params: { attention: '1' } });
});

test("a team member's name is not autocorrected", async () => {
  const { render } = await businessSetup();
  setMockParams({ id: 'new' });
  await render(<BizGate><StaffEditor /></BizGate>);
  expectNoAutocorrect(await screen.findByLabelText(ar.bizEd.staffName));
});

test("a field's error goes as soon as that field is changed, not at the next save", async () => {
  const { render } = await businessSetup();
  setMockParams({ id: 'new' });
  await render(<BizGate><StaffEditor /></BizGate>);
  await fireEvent.changeText(await screen.findByLabelText(ar.bizEd.staffPhone), '12');
  await press(ar.bizEd.save);
  expect(await screen.findByText(ar.errors.name_required)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(ar.bizEd.staffName), 'عبدالله');
  expect(screen.queryByText(ar.errors.name_required)).toBeNull();
  expect(screen.getByText(ar.errors.invalid_phone)).toBeTruthy(); // another field's error stays
  await fireEvent.changeText(screen.getByLabelText(ar.bizEd.staffPhone), '05');
  expect(screen.queryByText(ar.errors.invalid_phone)).toBeNull();
});

test('a refused save says right above the button to check the fields above, until they are fixed', async () => {
  const { render } = await businessSetup();
  setMockParams({ id: 'new' });
  await render(<BizGate><StaffEditor /></BizGate>);
  await screen.findByLabelText(ar.bizEd.staffName);
  await press(ar.bizEd.save);
  expectRightAbove(await screen.findByText(ar.common.checkAbove), ar.bizEd.save);
  await fireEvent.changeText(screen.getByLabelText(ar.bizEd.staffName), 'عبدالله');
  expect(screen.queryByText(ar.common.checkAbove)).toBeNull();
});
