import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import type { NewBusiness } from '@/data/bizTypes';
import { createDemoBackend } from '@/data/demo/demoBackend';
import { t } from '@/i18n';
import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { DEMO_USER, demoOwner } from '@/test/biz';
import { renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

import { BizGate } from '../BizGate';
import { BizBookingDetail } from './BizBookingDetail';

const CLINIC: Partial<NewBusiness> = { nameAr: 'عيادة التجربة', nameEn: 'Trial Clinic', categorySlug: 'pet_clinic', serves: 'both', vetLicence: 'VET-2024/118' };
const RANGE = ['2026-11-21T21:00:00.000Z', '2026-11-22T21:00:00.000Z'] as const;
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);

type Pick = 'completed' | 'raad' | 'walkIn';
/** The sample clinic's booking detail in business mode; `tomorrow` moves رعد's visit to the next day first. */
async function openDetail(pick: Pick, opts: { tomorrow?: boolean } = {}) {
  const { backend: first, businessId, storage } = await demoOwner(CLINIC);
  const today = await first.biz.bookings(businessId, ...RANGE);
  const booking = {
    completed: today.find((b) => b.status === 'completed' && b.petId),
    raad: today.find((b) => b.personName === 'رعد' && b.petId),
    walkIn: today.find((b) => b.source === 'walk_in'),
  }[pick]!;
  let backend = first;
  if (opts.tomorrow) {
    const raw = JSON.parse((await storage.getItem('demo-state'))!);
    const k = raw.biz.bookings.find((x: { id: string }) => x.id === booking.id);
    for (const f of ['start', 'end', 'busyUntil']) k[f] = new Date(Date.parse(k[f]) + 86_400_000).toISOString();
    await storage.setItem('demo-state', JSON.stringify(raw));
    backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage });
  }
  setMockParams({ id: booking.id, day: opts.tomorrow ? '2026-11-23' : '2026-11-22' });
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  return { backend, businessId, booking, render: () => renderWithProviders(<BizGate><BizBookingDetail /></BizGate>, { backend }) };
}

test("a pet booking shows the pet's health records: another clinic's named, the owner's labelled «أضافها المالك»; none can be changed here", async () => {
  const { render } = await openDetail('completed');
  await render();
  expect(await screen.findByText(ar.records.title)).toBeTruthy();
  expect(await screen.findByText('فحص عام')).toBeTruthy();
  expect(screen.getAllByText(/^(فحص عام|داء الكلب)$/).map((n) => n.props.children)).toEqual(['فحص عام', 'داء الكلب']);
  expect(screen.getByText(t('records.clinicLine', { name: 'عيادة الواحة البيطرية' }))).toBeTruthy();
  expect(screen.getByText(ar.records.byOwner)).toBeTruthy();
  expect(screen.queryByRole('button', { name: t('records.editOf', { name: 'فحص عام' }) })).toBeNull();
  expect(screen.queryByRole('button', { name: t('records.deleteOf', { name: 'داء الكلب' }) })).toBeNull();
});

test("after the visit the clinic adds a record (from today) that carries its name, and corrects it while it is new", async () => {
  const { render, backend, businessId, booking } = await openDetail('completed');
  await render();
  await screen.findByText('فحص عام');
  await press(ar.records.add);
  expect(screen.getByLabelText(t('records.part', { field: ar.records.date, part: ar.records.year })).props.value).toBe('٢٠٢٦');
  await type(ar.records.name, 'السعار');
  await press(ar.records.inOneYear);
  await press(ar.records.save);
  expect(await screen.findByText('السعار')).toBeTruthy();
  expect(screen.getByText(t('records.clinicLine', { name: 'عيادة التجربة' }))).toBeTruthy();
  expect((await backend.biz.clinicPetRecords(businessId, booking.petId!))[0]).toMatchObject({
    name: 'السعار', kind: 'vaccine', givenOn: '2026-11-22', nextDue: '2027-11-22', addedByOwner: false, editable: true,
  });

  await press(t('records.editOf', { name: 'السعار' }));
  await type(ar.records.name, 'داء الكلب (جرعة منشطة)');
  await press(ar.records.save);
  expect(await screen.findByText('داء الكلب (جرعة منشطة)')).toBeTruthy();
  expect(screen.queryByText('السعار')).toBeNull();
});

test('before the visit the add button gives way to «يمكن إضافة السجل بعد الزيارة»', async () => {
  const { render } = await openDetail('raad', { tomorrow: true });
  await render();
  expect(await screen.findByText('مضاد الطفيليات')).toBeTruthy();
  expect(screen.getByText(ar.errors.no_visit)).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.records.add })).toBeNull();
});

test('what the server refuses is said in the record\'s words: no_visit as «يمكن إضافة السجل بعد الزيارة», too_late as the 7 days', async () => {
  const { render, backend } = await openDetail('completed');
  const save = jest.spyOn(backend.biz, 'saveClinicRecord').mockRejectedValueOnce(new AppError('no_visit'));
  await render();
  await screen.findByText('فحص عام');
  await press(ar.records.add);
  await type(ar.records.name, 'فحص الأسنان');
  await press(ar.records.save);
  expect(await screen.findByText(ar.errors.no_visit)).toBeTruthy();
  await press(ar.records.save);
  expect(await screen.findByText('فحص الأسنان')).toBeTruthy();

  save.mockRejectedValueOnce(new AppError('too_late'));
  await press(t('records.editOf', { name: 'فحص الأسنان' }));
  await press(ar.records.save);
  expect(await screen.findByText(ar.records.tooLate)).toBeTruthy();
});

test('a booking that is not for a pet has no records panel', async () => {
  const { render } = await openDetail('walkIn');
  await render();
  await screen.findByText(ar.bizCal.detailTitle);
  expect(screen.queryByText(ar.records.title)).toBeNull();
});

test('records the clinic cannot read (a project without them yet) leave the booking detail as it was', async () => {
  const { render, backend } = await openDetail('completed');
  // The records functions are missing (PGRST202 / 42883): the only error that hides the panel (Plan 18).
  const read = jest.spyOn(backend.biz, 'clinicPetRecords').mockRejectedValue(new AppError('not_supported'));
  await render();
  await screen.findByText(ar.bizCal.detailTitle);
  await waitFor(() => expect(read).toHaveBeenCalled());
  expect(screen.queryByText(ar.records.title)).toBeNull();
  expect(screen.getByRole('button', { name: ar.bizCal.toNoShow })).toBeTruthy();
});

test('any other failure to read the records keeps the panel, with the error and a retry (Plan 18)', async () => {
  const { render, backend } = await openDetail('completed');
  const read = jest.spyOn(backend.biz, 'clinicPetRecords').mockRejectedValueOnce(new AppError('unknown'));
  await render();
  expect(await screen.findByText(ar.records.title)).toBeTruthy();
  expect(await screen.findByText(ar.errors.unknown)).toBeTruthy();
  await press(ar.common.retry);
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.queryByText(ar.errors.unknown)).toBeNull());
});
