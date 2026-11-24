import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { getDraft, setDraft } from '@/state/draft';
import { memoryStorage, mockRouter, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

import { BookingFlow } from './BookingFlow';

const { ids } = SEED;
const GROOMING = ids.petGrooming; // sizes: small 80, medium 120, large 180
const CHECKUP = ids.petCheckup; // 120 for every pet
const CLINIC = ids.petClinic;
const FIRST_TIME = '٩:٣٠ ص';
const FIRST_START = '2026-11-22T06:30:00.000Z';

const newBackend = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });

async function renderFlow(opts: { serviceId?: string; signedIn?: boolean; gender?: 'male' | 'female' } = {}) {
  const backend = newBackend();
  const create = jest.spyOn(backend, 'createBooking');
  setMockParams({ serviceId: opts.serviceId ?? GROOMING, businessId: CLINIC });
  const r = await renderWithProviders(<BookingFlow />, {
    backend, signedIn: opts.signedIn ?? true,
    profile: { fullName: 'سارة', gender: opts.gender ?? 'female', consentedAt: '2026-11-01T00:00:00Z' },
  });
  return { ...r, backend, create };
}
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const cont = () => press(ar.booking.continue);

async function toConfirmFor(petName: RegExp) {
  await fireEvent.press(await screen.findByRole('radio', { name: petName }));
  await cont();
  await screen.findByText(ar.booking.steps.staffClinic);
  await cont();
  await screen.findByText(ar.booking.steps.time);
  await press(ar.booking.today);
  await fireEvent.press(await screen.findByRole('button', { name: FIRST_TIME }));
  await cont();
  await screen.findByText(ar.booking.steps.confirm);
}

beforeEach(() => { jest.restoreAllMocks(); });

test('at a pet clinic the first step asks which pet; the booking is for it, at the price for its size', async () => {
  const { backend, create } = await renderFlow();
  expect(await screen.findByText(ar.booking.steps.pet)).toBeTruthy();
  expect(screen.queryByRole('radio', { name: ar.booking.me })).toBeNull();
  expect(await screen.findByText('قطة · صغير، ٨٠ ر.س')).toBeTruthy();
  expect(screen.getByText('كلب · كبير، ١٨٠ ر.س')).toBeTruthy();
  await cont();
  expect(screen.getByText(ar.booking.pickPet)).toBeTruthy();
  expect(screen.getByText(ar.booking.steps.pet)).toBeTruthy();

  await toConfirmFor(/رعد/);
  const summary = screen.getByText(ar.booking.summary.pet).parent!.parent!;
  expect(within(summary).getByText('رعد')).toBeTruthy();
  expect(screen.queryByText(ar.booking.summary.person)).toBeNull();
  expect(screen.getByText('١٨٠ ر.س')).toBeTruthy();
  expect(screen.getByText(ar.booking.sizePrice.replace('{{size}}', ar.pets.sizeOf.large))).toBeTruthy();

  await press(ar.booking.confirm);
  expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
  const [, raad] = await backend.listPets();
  expect(create).toHaveBeenCalledWith({ serviceId: GROOMING, start: FIRST_START, petId: raad.id });
  expect((await backend.myBookings(true))[0]).toMatchObject({ personName: 'رعد', petId: raad.id, price: 180 });
});

test('the staff step at a clinic says specialist: the screen label, the first option and its hint', async () => {
  await renderFlow();
  await fireEvent.press(await screen.findByRole('radio', { name: /رعد/ }));
  await cont();
  await screen.findByText(ar.booking.steps.staffClinic);
  expect(screen.getByLabelText(ar.booking.steps.staffClinic, { exact: true })).toBeTruthy();
  expect(screen.getByText(ar.booking.anyStaffClinic)).toBeTruthy();
  expect(screen.getByText(ar.booking.anyStaffClinicHint)).toBeTruthy();
  expect(screen.queryByText(ar.booking.anyStaff)).toBeNull();
});

test('the confirm summary at a clinic says specialist for the staff row, and «any specialist» when none was chosen', async () => {
  await renderFlow();
  await toConfirmFor(/رعد/);
  expect(screen.getByText(ar.booking.summary.staffClinic)).toBeTruthy();
  expect(screen.getByText(ar.booking.anyStaffClinic)).toBeTruthy();
  expect(screen.queryByText(ar.booking.summary.staff)).toBeNull();
  expect(screen.queryByText(ar.booking.anyStaff)).toBeNull();
});

// The clinic's services sit in its men's section: a woman (above) and a man book alike.
test("the booker's gender plays no part: a man books his cat at the same clinic", async () => {
  const { create } = await renderFlow({ gender: 'male' });
  await toConfirmFor(/لولو/);
  expect(screen.getByText('٨٠ ر.س')).toBeTruthy();
  await press(ar.booking.confirm);
  expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
  expect(create).toHaveBeenCalledTimes(1);
});

test('a service without size prices shows no price per pet', async () => {
  await renderFlow({ serviceId: CHECKUP });
  expect(await screen.findByText('قطة · صغير')).toBeTruthy();
  expect(screen.getByText('كلب · كبير')).toBeTruthy();
});

test('«إضافة حيوان» opens the pet editor for this booking', async () => {
  await renderFlow();
  await fireEvent.press(await screen.findByRole('button', { name: ar.booking.addPet }));
  expect(mockRouter.push).toHaveBeenLastCalledWith(`/pet/new?forService=${GROOMING}`);
});

test('without pets the step says to add one first', async () => {
  const backend = newBackend();
  await backend.verifyCode('+966500000001', '123456');
  for (const p of await backend.listPets()) await backend.deletePet(p.id);
  setMockParams({ serviceId: GROOMING, businessId: CLINIC });
  await renderWithProviders(<BookingFlow />, { backend, signedIn: true });
  expect(await screen.findByText(ar.booking.noPets)).toBeTruthy();
  expect(screen.getByRole('button', { name: ar.booking.addPet })).toBeTruthy();
});

test('signed out, the pet step asks to sign in first and comes back to it', async () => {
  await renderFlow({ signedIn: false });
  expect(await screen.findByText(ar.booking.petSignIn)).toBeTruthy();
  await press(ar.booking.signIn);
  const back = `/book/${GROOMING}?businessId=${CLINIC}`;
  expect(mockRouter.push).toHaveBeenLastCalledWith(`/(auth)/sign-in?returnTo=${encodeURIComponent(back)}`);
});

test('a chosen pet that was deleted meanwhile is chosen again', async () => {
  const backend = newBackend();
  await backend.verifyCode('+966500000001', '123456');
  setDraft(GROOMING, { petId: '32000000-0000-4000-8000-999999999999', staffId: 'any', day: '2026-11-22',
    slot: { start: FIRST_START, end: '2026-11-22T07:30:00.000Z', staffIds: [] } });
  setMockParams({ serviceId: GROOMING, businessId: CLINIC, step: 'confirm' });
  await renderWithProviders(<BookingFlow />, { backend, signedIn: true });
  expect(await screen.findByText(ar.booking.steps.pet)).toBeTruthy();
  await waitFor(() => expect(getDraft(GROOMING).petId).toBeNull());
});

test("someone else's pet is refused on confirm with its own message", async () => {
  const { create } = await renderFlow();
  await toConfirmFor(/لولو/);
  create.mockRejectedValueOnce(new AppError('not_your_pet'));
  await press(ar.booking.confirm);
  expect(await screen.findByText(ar.errors.not_your_pet)).toBeTruthy();
});

test('the staff step at a clinic reads «اختر المختص» (the barber flow keeps «اختر الموظف» in BookingFlow.test)', async () => {
  await renderFlow();
  await fireEvent.press(await screen.findAllByRole('radio').then((r) => r[0]));
  await cont();
  expect(await screen.findByText('اختر المختص')).toBeTruthy();
  expect(screen.queryByText('اختر الموظف')).toBeNull();
});
