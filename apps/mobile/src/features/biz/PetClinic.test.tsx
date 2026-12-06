import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import type { NewBusiness } from '@/data/bizTypes';
import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import { AdminBusinessDetail } from '@/features/admin/AdminBusinessDetail';
import { AdminHome } from '@/features/admin/AdminHome';
import { ar } from '@/i18n/ar';
import { isolateOther } from '@/lib/bidi';
import { riyadhDay } from '@/lib/dates';
import { DEMO_USER, demoOwner } from '@/test/biz';
import { expectNoAutocorrect, memoryStorage, mockRouter, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

import { BizGate } from './BizGate';
import { BizBookingCard } from './calendar/BizBookingCard';
import { BizBookingDetail } from './calendar/BizBookingDetail';
import { ClientDetail } from './clients/ClientDetail';
import { Manage } from './editors/Manage';
import { RoomEditor } from './editors/RoomEditor';
import { ServiceEditor } from './editors/ServiceEditor';
import { StaffEditor } from './editors/StaffEditor';
import { Settings } from './hours/Settings';
import { Register } from './register/Register';

const CLINIC: Partial<NewBusiness> = { nameAr: 'عيادة التجربة', categorySlug: 'pet_clinic', serves: 'both', vetLicence: 'VET-2024/118' };
const RANGE = ['2026-11-21T21:00:00.000Z', '2026-11-23T21:00:00.000Z'] as const;
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);

/** The demo owner's sample pet clinic, in business mode; `pending` puts it back to waiting for approval. */
async function clinic(opts: { pending?: boolean } = {}) {
  const { backend, businessId, storage } = await demoOwner(CLINIC);
  if (opts.pending) {
    const raw = JSON.parse((await storage.getItem('demo-state'))!);
    raw.biz.businesses.find((b: { id: string }) => b.id === businessId).status = 'pending';
    await storage.setItem('demo-state', JSON.stringify(raw));
  }
  const fresh = opts.pending ? createDemoBackend({ now: () => new Date(TEST_NOW), storage }) : backend;
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  return { backend: fresh, businessId, render: (ui: ReactElement) => renderWithProviders(<BizGate>{ui}</BizGate>, { backend: fresh }) };
}

describe('sign-up', () => {
  test('a pet clinic gives its veterinary licence (checked first) and serves everyone without being asked', async () => {
    const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
    const register = jest.spyOn(backend.biz, 'registerBusiness');
    await renderWithProviders(<Register />, { backend, signedIn: true });
    await screen.findByRole('button', { name: 'حلاق' });
    expect(screen.queryByLabelText(ar.biz.reg.licence)).toBeNull();
    await type(ar.biz.reg.nameAr, 'عيادة الرفق');
    await press('عيادة بيطرية وتجميل');
    expect(screen.queryByRole('button', { name: ar.biz.reg.servesMen })).toBeNull();
    expect(screen.getByText(ar.biz.reg.petServesAll)).toBeTruthy();
    await press('بريدة');
    await type(ar.biz.reg.cr, '1010123456');
    await press(ar.biz.reg.submit);
    expect(await screen.findByText(ar.errors.invalid_licence)).toBeTruthy();
    await type(ar.biz.reg.licence, 'رخصة ١٢');
    await press(ar.biz.reg.submit);
    expect(screen.getByText(ar.errors.invalid_licence)).toBeTruthy();
    expect(register).not.toHaveBeenCalled();
    await type(ar.biz.reg.licence, ' VET-٢٠٢٤/118 ');
    await press(ar.biz.reg.submit);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/calendar'));
    expect(register).toHaveBeenCalledWith(expect.objectContaining({ categorySlug: 'pet_clinic', serves: 'both', vetLicence: 'VET-2024/118' }));
  });
});

describe('settings', () => {
  test('an approved pet clinic shows its licence, read-only', async () => {
    const { render } = await clinic();
    await render(<Settings />);
    await screen.findByLabelText(ar.bizSet.prayerMinutes);
    expect(screen.getByText(ar.bizSet.licence)).toBeTruthy();
    expect(screen.getByText('VET-2024/118')).toBeTruthy();
    expect(screen.queryByLabelText(ar.bizSet.licence)).toBeNull();
  });

  test('while waiting for approval the licence can be corrected; a bad one is refused under its field', async () => {
    const { backend, businessId, render } = await clinic({ pending: true });
    const update = jest.spyOn(backend.biz, 'updateSettings');
    await render(<Settings />);
    await screen.findByLabelText(ar.bizSet.licence);
    expectNoAutocorrect(screen.getByLabelText(ar.bizSet.licence));
    await type(ar.bizSet.licence, 'x');
    await press(ar.bizSet.save);
    expect(await screen.findByText(ar.errors.invalid_licence)).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
    await type(ar.bizSet.licence, 'VET-2025/7');
    await press(ar.bizSet.save);
    expect(await screen.findByText(ar.bizSet.saved)).toBeTruthy();
    expect((await backend.biz.getSettings(businessId)).vetLicence).toBe('VET-2025/7');
  });

  test('a barber has no licence row, and saving does not mention it', async () => {
    const { backend, businessId } = await demoOwner();
    await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
    const update = jest.spyOn(backend.biz, 'updateSettings');
    await renderWithProviders(<BizGate><Settings /></BizGate>, { backend });
    await screen.findByLabelText(ar.bizSet.prayerMinutes);
    expect(screen.queryByText(ar.bizSet.licence)).toBeNull();
    await press(ar.bizSet.save);
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0][1]).not.toHaveProperty('vetLicence');
  });
});

describe('service editor', () => {
  test('a pet clinic prices a service by size: all three or none; the price becomes the lowest; no same-gender rule', async () => {
    const { backend, businessId, render } = await clinic();
    setMockParams({ id: 'new' });
    await render(<ServiceEditor />);
    await screen.findByLabelText(ar.bizEd.nameAr);
    await type(ar.bizEd.nameAr, 'قص أظافر');
    expect(screen.queryByRole('switch', { name: ar.bizEd.sameGender })).toBeNull();
    await fireEvent(screen.getByRole('switch', { name: ar.bizEd.sizePrices }), 'valueChange', true);
    expect(screen.queryByLabelText(ar.bizEd.price)).toBeNull();
    await type(ar.bizEd.priceSmall, '٤٠');
    await type(ar.bizEd.priceMedium, '٦٠');
    await press(ar.bizEd.save);
    expect(await screen.findByText(ar.bizEd.sizePricesInvalid)).toBeTruthy();
    await type(ar.bizEd.priceLarge, '٩٠٫٥');
    await press(ar.bizEd.save);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect((await backend.biz.listServices(businessId)).find((s) => s.nameAr === 'قص أظافر'))
      .toMatchObject({ price: 40, sizePrices: { small: 40, medium: 60, large: 90.5 }, sameGenderStaff: false });
  });

  test('turning size prices off keeps one price for every pet', async () => {
    const { backend, businessId, render } = await clinic();
    const grooming = (await backend.biz.listServices(businessId)).find((s) => s.sizePrices !== null)!;
    setMockParams({ id: grooming.id });
    await render(<ServiceEditor />);
    expect((await screen.findByLabelText(ar.bizEd.priceLarge)).props.value).toBe('١٨٠');
    await fireEvent(screen.getByRole('switch', { name: ar.bizEd.sizePrices }), 'valueChange', false);
    await type(ar.bizEd.price, '١٠٠');
    await press(ar.bizEd.save);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect((await backend.biz.listServices(businessId)).find((s) => s.id === grooming.id)).toMatchObject({ price: 100, sizePrices: null });
  });

  test('a barber has no size prices', async () => {
    const { backend, businessId } = await demoOwner();
    await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
    setMockParams({ id: 'new' });
    await renderWithProviders(<BizGate><ServiceEditor /></BizGate>, { backend });
    await screen.findByLabelText(ar.bizEd.nameAr);
    expect(screen.queryByRole('switch', { name: ar.bizEd.sizePrices })).toBeNull();
  });
});

describe('calendar', () => {
  test("a pet booking's card names the pet with its kind, breed and size", async () => {
    const { backend, businessId } = await clinic();
    const lulu = (await backend.biz.bookings(businessId, ...RANGE)).find((b) => b.personName === 'لولو')!;
    await renderWithProviders(<BizBookingCard booking={lulu} showStaff={false} onPress={() => {}} />);
    expect(screen.getByText('لولو')).toBeTruthy();
    expect(screen.getByText('قطة · شيرازي · صغير')).toBeTruthy();
    expect(screen.getByRole('button').props.accessibilityLabel).toContain('قطة · شيرازي · صغير');
  });

  test("the detail shows the pet's basics: kind, breed, size, age in Arabic, sex", async () => {
    const { backend, businessId, render } = await clinic();
    const lulu = (await backend.biz.bookings(businessId, ...RANGE)).find((b) => b.personName === 'لولو' && b.status === 'confirmed')!;
    setMockParams({ id: lulu.id, day: riyadhDay(new Date(lulu.start)) });
    await render(<BizBookingDetail />);
    const card = (await screen.findByText(ar.bizCal.pet)).parent!.parent!;
    expect(within(card).getByText('لولو')).toBeTruthy();
    expect(screen.getByText('قطة')).toBeTruthy();
    expect(screen.getByText('شيرازي')).toBeTruthy();
    expect(screen.getByText('صغير')).toBeTruthy();
    expect(screen.getByText('٣ سنوات و٨ أشهر')).toBeTruthy();
    expect(screen.getByText('أنثى')).toBeTruthy();
    expect(screen.queryByText(ar.bizCal.person)).toBeNull();
    expect(screen.getByText(ar.bizCal.petOwnerPhone)).toBeTruthy();
  });
});

describe('clients', () => {
  test("a clinic's client is the owner; their page lists the pets and names the pet on each visit", async () => {
    const { render } = await clinic();
    setMockParams({ phone: '+966500000201' });
    await render(<ClientDetail />);
    expect(await screen.findByText('عبدالله المطيري')).toBeTruthy();
    expect(screen.getByText(ar.bizClients.pets)).toBeTruthy();
    expect(screen.getByText('لولو (قطة)')).toBeTruthy();
    const rows = screen.getAllByTestId(/^history-/);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(within(r).getByText('لولو · قطة')).toBeTruthy();
  });
});

describe('admin', () => {
  test('the list and the business page show a pet clinic\'s licence', async () => {
    const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
    await renderWithProviders(<AdminHome />, { backend, signedIn: true });
    await fireEvent.press(await screen.findByRole('radio', { name: ar.admin.tabs.approved }));
    const card = await screen.findByRole('button', { name: /عيادة رفيق البيطرية/ });
    expect(within(card).getByText(ar.admin.licenceLine.replace('{{licence}}', isolateOther('VET-2025/041', 'ar')))).toBeTruthy();
    expect(screen.getAllByText(/VET-/)).toHaveLength(1);
  });

  test('the business page shows the licence next to the CR', async () => {
    setMockParams({ id: SEED.ids.petClinic });
    await renderWithProviders(<AdminBusinessDetail />, { signedIn: true });
    expect(await screen.findByText(ar.admin.vetLicence)).toBeTruthy();
    expect(screen.getByText('VET-2025/041')).toBeTruthy();
  });
});

describe('one section at a clinic', () => {
  const menSection = async (backend: Awaited<ReturnType<typeof clinic>>['backend'], businessId: string) =>
    (await backend.biz.getSettings(businessId)).sections.find((x) => x.gender === 'male')!.id;

  test('the service editor has no section choice; a new service goes in the clinic section', async () => {
    const { backend, businessId, render } = await clinic();
    setMockParams({ id: 'new' });
    await render(<ServiceEditor />);
    await screen.findByLabelText(ar.bizEd.nameAr);
    expect(screen.queryByText(ar.bizEd.section)).toBeNull();
    expect(screen.queryByRole('radio', { name: ar.bizEd.sectionWomen })).toBeNull();
    await type(ar.bizEd.nameAr, 'تطعيم');
    await type(ar.bizEd.price, '٥٠');
    await press(ar.bizEd.save);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    const saved = (await backend.biz.listServices(businessId)).find((x) => x.nameAr === 'تطعيم')!;
    expect(saved.sectionId).toBe(await menSection(backend, businessId));
  });

  test('the staff editor has no section choice but a gender choice; a female vet is added in the clinic section and linked to a service', async () => {
    const { backend, businessId, render } = await clinic();
    const grooming = (await backend.biz.listServices(businessId)).find((x) => x.sizePrices !== null)!;
    setMockParams({ id: 'new' });
    await render(<StaffEditor />);
    await screen.findByLabelText(ar.bizEd.staffName);
    expect(screen.queryByText(ar.bizEd.section)).toBeNull();
    await type(ar.bizEd.staffName, 'د. ريم الحربي');
    await press(ar.bizEd.save);
    expect(await screen.findByText(ar.bizEd.pickStaffGender)).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: ar.bizEd.female }));
    await press(grooming.nameAr);
    await press(ar.bizEd.save);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    const vet = (await backend.biz.listStaff(businessId)).find((m) => m.name === 'د. ريم الحربي')!;
    expect(vet).toMatchObject({ gender: 'female', sectionId: await menSection(backend, businessId), serviceIds: [grooming.id] });
    expect((await backend.biz.listServices(businessId)).find((x) => x.id === grooming.id)!.staffIds).toContain(vet.id);
  });

  test('the room editor has no section choice; a new room goes in the clinic section', async () => {
    const { backend, businessId, render } = await clinic();
    setMockParams({ id: 'new' });
    await render(<RoomEditor />);
    await screen.findByLabelText(ar.bizEd.roomName);
    expect(screen.queryByText(ar.bizEd.section)).toBeNull();
    await type(ar.bizEd.roomName, 'غرفة الكشف');
    await press(ar.bizEd.save);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect((await backend.biz.listRooms(businessId)).find((r) => r.name === 'غرفة الكشف')?.sectionId).toBe(await menSection(backend, businessId));
  });

  test('Manage names no section at a clinic, and still offers rooms', async () => {
    const { render } = await clinic();
    await render(<Manage />);
    await screen.findByRole('button', { name: 'كشف عام' });
    expect(screen.queryByText(new RegExp(ar.bizEd.sectionMen))).toBeNull();
    expect(screen.getByText('من ٨٠ ر.س')).toBeTruthy();
    expect(screen.getByText(ar.bizEd.rooms)).toBeTruthy();
  });

  test('a spa still chooses the section, and its staff take their section\'s gender', async () => {
    const { backend, businessId } = await demoOwner({ nameAr: 'سبا التجربة', categorySlug: 'spa', serves: 'both' });
    await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
    setMockParams({ id: 'new' });
    await renderWithProviders(<BizGate><StaffEditor /></BizGate>, { backend });
    await screen.findByLabelText(ar.bizEd.staffName);
    expect(screen.getByText(ar.bizEd.section)).toBeTruthy();
    expect(screen.queryByRole('radio', { name: ar.bizEd.female })).toBeNull();
  });
});
