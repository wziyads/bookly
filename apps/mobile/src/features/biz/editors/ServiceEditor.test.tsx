import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { businessSetup, renderInBusiness } from '@/test/biz';
import { expectNoAutocorrect, expectRightAbove, mockRouter, setMockParams } from '@/test/render';

import { BizGate } from '../BizGate';
import { ServiceEditor } from './ServiceEditor';

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const toggle = (name: string) => screen.getByRole('switch', { name });

test('a new long service defaults to continuing through prayer, and is saved with the chosen staff', async () => {
  setMockParams({ id: 'new' });
  const { backend, businessId } = await renderInBusiness(<BizGate><ServiceEditor /></BizGate>);
  await fireEvent.changeText(await screen.findByLabelText(ar.bizEd.nameAr), 'حلاقة عريس');
  await fireEvent.changeText(screen.getByLabelText(ar.bizEd.duration), '١٢٠');
  expect(toggle(ar.bizEd.throughPrayer).props.value).toBe(true);
  await fireEvent.changeText(screen.getByLabelText(ar.bizEd.price), '٢٥٠');
  const [first] = await backend.biz.listStaff(businessId);
  await press(first.name);
  await press(ar.bizEd.save);
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  const saved = (await backend.biz.listServices(businessId)).find((s) => s.nameAr === 'حلاقة عريس')!;
  expect(saved).toMatchObject({ durationMin: 120, price: 250, throughPrayer: true, staffIds: [first.id] });
});

test('out-of-range numbers are shown under their fields and nothing is saved', async () => {
  setMockParams({ id: 'new' });
  const { backend } = await renderInBusiness(<BizGate><ServiceEditor /></BizGate>);
  const save = jest.spyOn(backend.biz, 'saveService');
  await fireEvent.changeText(await screen.findByLabelText(ar.bizEd.nameAr), 'x');
  await fireEvent.changeText(screen.getByLabelText(ar.bizEd.duration), '٤');
  await fireEvent.changeText(screen.getByLabelText(ar.bizEd.price), '-1');
  await press(ar.bizEd.save);
  expect(await screen.findByText(ar.bizEd.durationRange)).toBeTruthy();
  expect(screen.getByText(ar.bizEd.priceInvalid)).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});

test('in a spa, same-gender staff is on and cannot be turned off', async () => {
  setMockParams({ id: 'new' });
  await renderInBusiness(<BizGate><ServiceEditor /></BizGate>, { input: { categorySlug: 'spa', serves: 'women' } });
  const sw = await screen.findByRole('switch', { name: ar.bizEd.sameGender });
  expect(sw.props.value).toBe(true);
  expect(sw.props.disabled).toBe(true);
  expect(screen.getByText(ar.bizEd.sameGenderSpa)).toBeTruthy();
});

test('deleting a booked service offers to deactivate it instead', async () => {
  const { backend, businessId, render } = await businessSetup();
  const booked = (await backend.biz.listServices(businessId))[0]; // the sample bookings use it
  setMockParams({ id: booked.id });
  await render(<BizGate><ServiceEditor /></BizGate>);
  await screen.findByRole('button', { name: ar.bizEd.delete });
  await press(ar.bizEd.delete);
  await press(ar.bizEd.deleteConfirm);
  expect(await screen.findByText(ar.bizEd.inUse)).toBeTruthy();
  await press(ar.bizEd.deactivate);
  await waitFor(async () => expect((await backend.biz.listServices(businessId)).find((s) => s.id === booked.id)?.active).toBe(false));
});

test('an unused service can be deleted', async () => {
  const { backend, businessId, render } = await businessSetup();
  const svc = (await backend.biz.listServices(businessId))[3]; // kids haircut: no sample bookings
  setMockParams({ id: svc.id });
  await render(<BizGate><ServiceEditor /></BizGate>);
  await screen.findByRole('button', { name: ar.bizEd.delete });
  await press(ar.bizEd.delete);
  await press(ar.bizEd.deleteConfirm);
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect((await backend.biz.listServices(businessId)).some((s) => s.id === svc.id)).toBe(false);
});

describe('home visits', () => {
  test('with home visits on, a service can be offered as a home visit', async () => {
    const { backend, businessId, render } = await businessSetup();
    await backend.biz.updateSettings(businessId, { homeVisits: true });
    const [service] = await backend.biz.listServices(businessId);
    const save = jest.spyOn(backend.biz, 'saveService');
    setMockParams({ id: service.id });
    await render(<BizGate><ServiceEditor /></BizGate>);
    const sw = await screen.findByRole('switch', { name: ar.bizEd.homeVisit });
    expect(sw.props.value).toBe(false);
    await fireEvent(sw, 'valueChange', true);
    await press(ar.bizEd.save);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(save).toHaveBeenCalledWith(businessId, expect.objectContaining({ id: service.id, homeVisit: true }));
    expect((await backend.biz.listServices(businessId)).find((s) => s.id === service.id)?.homeVisit).toBe(true);
  });

  test('with home visits off, the switch is hidden and the saved choice is kept', async () => {
    const { backend, businessId, render } = await businessSetup();
    const [first] = await backend.biz.listServices(businessId);
    await backend.biz.saveService(businessId, { ...first, homeVisit: true });
    const save = jest.spyOn(backend.biz, 'saveService');
    setMockParams({ id: first.id });
    await render(<BizGate><ServiceEditor /></BizGate>);
    await screen.findByLabelText(ar.bizEd.nameAr);
    expect(screen.queryByRole('switch', { name: ar.bizEd.homeVisit })).toBeNull();
    await press(ar.bizEd.save);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(save.mock.calls[0][1]).not.toHaveProperty('homeVisit');
    expect((await backend.biz.listServices(businessId)).find((s) => s.id === first.id)?.homeVisit).toBe(true);
  });
});

test("the service's names are not autocorrected", async () => {
  setMockParams({ id: 'new' });
  await renderInBusiness(<BizGate><ServiceEditor /></BizGate>);
  expectNoAutocorrect(await screen.findByLabelText(ar.bizEd.nameAr));
  expectNoAutocorrect(screen.getByLabelText(ar.bizEd.nameEn));
});

test("a field's error goes as soon as that field is changed, not at the next save", async () => {
  setMockParams({ id: 'new' });
  await renderInBusiness(<BizGate><ServiceEditor /></BizGate>);
  await fireEvent.changeText(await screen.findByLabelText(ar.bizEd.duration), '٤');
  await press(ar.bizEd.save);
  expect(await screen.findByText(ar.errors.name_required)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(ar.bizEd.nameAr), 'حلاقة');
  expect(screen.queryByText(ar.errors.name_required)).toBeNull();
  expect(screen.getByText(ar.bizEd.durationRange)).toBeTruthy(); // another field's error stays
  await fireEvent.changeText(screen.getByLabelText(ar.bizEd.duration), '٣٠');
  expect(screen.queryByText(ar.bizEd.durationRange)).toBeNull();
  await fireEvent.changeText(screen.getByLabelText(ar.bizEd.price), '٥٠');
  expect(screen.queryByText(ar.bizEd.priceInvalid)).toBeNull();
});

test('a refused save says right above the button to check the fields above, until they are fixed', async () => {
  setMockParams({ id: 'new' });
  await renderInBusiness(<BizGate><ServiceEditor /></BizGate>);
  await screen.findByLabelText(ar.bizEd.nameAr);
  await press(ar.bizEd.save);
  expectRightAbove(await screen.findByText(ar.common.checkAbove), ar.bizEd.save);
  await fireEvent.changeText(screen.getByLabelText(ar.bizEd.nameAr), 'حلاقة');
  await fireEvent.changeText(screen.getByLabelText(ar.bizEd.price), '٥٠');
  expect(screen.queryByText(ar.common.checkAbove)).toBeNull();
});
