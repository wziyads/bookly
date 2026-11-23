import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { DEMO_PETS } from '@/data/demo/seed';
import { t } from '@/i18n';
import { ar } from '@/i18n/ar';
import { addDays, dualDate } from '@/lib/dates';
import { AppError } from '@/lib/errors';
import { expectNoAutocorrect, expectRightAbove, memoryStorage, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

import { PetEditor } from './PetEditor';

jest.mock('@/features/biz/photos/pickImage', () => ({ pickImage: jest.fn() }));

const DAY = '2026-11-22';
const [LULU, RAAD] = DEMO_PETS.map((p) => p.id);
const newBackend = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const radio = (name: string) => fireEvent.press(screen.getByRole('radio', { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const part = (field: string, which: string) => t('records.part', { field, part: which });
const date = (d: string) => dualDate(d, 'ar', true);
async function typeDate(field: string, day: string, month: string, year: string) {
  await type(part(field, ar.records.day), day);
  await type(part(field, ar.records.month), month);
  await type(part(field, ar.records.year), year);
}

async function open(petId: string, backend = newBackend()) {
  setMockParams({ id: petId });
  const r = await renderWithProviders(<PetEditor />, { backend, signedIn: true });
  await screen.findByText(ar.records.title);
  await screen.findByText(ar.records.add);
  return { ...r, backend };
}

test('the pet page lists its health records newest first, with the day, the next due day and who added each', async () => {
  await open(LULU);
  expect(screen.getAllByText(/^(فحص عام|اللقاح الرباعي)$/).map((n) => n.props.children)).toEqual(['فحص عام', 'اللقاح الرباعي']);
  expect(screen.getByText(ar.records.kindOf.checkup)).toBeTruthy();
  expect(screen.getByText(ar.records.kindOf.vaccine)).toBeTruthy();
  expect(screen.getByText(ar.records.byOwner)).toBeTruthy();
  expect(screen.getByText(t('records.clinicLine', { name: 'عيادة رفيق البيطرية' }))).toBeTruthy();
  expect(screen.getByText(t('records.givenLine', { date: date(addDays(DAY, -355)) }))).toBeTruthy();
  expect(screen.getByText(t('records.dueLine', { date: date(addDays(DAY, 10)) }))).toBeTruthy();
  // Only the owner's own record can be corrected; any record can be deleted.
  expect(screen.getByRole('button', { name: t('records.editOf', { name: 'فحص عام' }) })).toBeTruthy();
  expect(screen.queryByRole('button', { name: t('records.editOf', { name: 'اللقاح الرباعي' }) })).toBeNull();
  expect(screen.getByRole('button', { name: t('records.deleteOf', { name: 'اللقاح الرباعي' }) })).toBeTruthy();
});

test('the owner adds an older record; a day after today, a next due not after it, or a Hijri year is refused before saving', async () => {
  const { backend } = await open(RAAD);
  const save = jest.spyOn(backend, 'savePetRecord');
  await press(ar.records.add);
  await press(ar.records.save);
  expect(screen.getByText(ar.errors.name_required)).toBeTruthy();
  expect(screen.getByText(ar.records.dateBad)).toBeTruthy();

  await radio(ar.records.kindOf.treatment);
  await type(ar.records.name, ' مضاد الطفيليات ');
  await typeDate(ar.records.date, '٢٣', '١١', '٢٠٢٦'); // tomorrow
  await press(ar.records.save);
  expect(screen.getByText(ar.records.dateFuture)).toBeTruthy();
  await typeDate(ar.records.date, '٢٣', '١٠', '٢٠٢٦');
  await typeDate(ar.records.nextDue, '١', '١٠', '٢٠٢٦');
  await press(ar.records.save);
  expect(screen.getByText(ar.records.dueAfter)).toBeTruthy();
  await typeDate(ar.records.nextDue, '1', '1', '1448');
  await press(ar.records.save);
  expect(screen.getByText(ar.records.dateHijri)).toBeTruthy();
  expect(save).not.toHaveBeenCalled();

  // Three months from the day given, shown in both calendars.
  await press(ar.records.inThreeMonths);
  expect(screen.getByText(date('2027-01-23'))).toBeTruthy();
  await type(ar.records.note, 'قرص واحد');
  await press(ar.records.save);
  await waitFor(() => expect(save).toHaveBeenCalledWith(RAAD, {
    kind: 'treatment', name: 'مضاد الطفيليات', givenOn: '2026-10-23', nextDue: '2027-01-23', note: 'قرص واحد',
  }));
  expect(await screen.findByText('مضاد الطفيليات')).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.records.save })).toBeNull();
  expect(screen.getAllByText(ar.records.byOwner)).toHaveLength(2);
});

test('the owner corrects their own record from what was saved; cancelling leaves it as it was', async () => {
  const { backend } = await open(LULU);
  await press(t('records.editOf', { name: 'فحص عام' }));
  expect(screen.getByLabelText(ar.records.name).props.value).toBe('فحص عام');
  await type(ar.records.name, 'فحص قبل السفر');
  await press(ar.records.cancel);
  expect(screen.getByText('فحص عام')).toBeTruthy();

  await press(t('records.editOf', { name: 'فحص عام' }));
  await type(ar.records.name, 'فحص قبل السفر');
  await press(ar.records.save);
  expect(await screen.findByText('فحص قبل السفر')).toBeTruthy();
  expect((await backend.petRecords(LULU))[0]).toMatchObject({ name: 'فحص قبل السفر', kind: 'checkup', givenOn: addDays(DAY, -200), nextDue: null });
});

test("any record is deleted after confirming; a clinic's says that the clinic will no longer see it", async () => {
  const { backend } = await open(LULU);
  await press(t('records.deleteOf', { name: 'اللقاح الرباعي' }));
  expect(screen.getByText(t('records.deleteTitle', { name: 'اللقاح الرباعي' }))).toBeTruthy();
  expect(screen.getByText(t('records.deleteClinicBody', { clinic: 'عيادة رفيق البيطرية' }))).toBeTruthy();
  await press(ar.records.deleteKeep);
  expect(await backend.petRecords(LULU)).toHaveLength(2);

  await press(t('records.deleteOf', { name: 'اللقاح الرباعي' }));
  await press(ar.records.deleteConfirm);
  await waitFor(() => expect(screen.queryByText('اللقاح الرباعي')).toBeNull());
  expect((await backend.petRecords(LULU)).map((r) => r.name)).toEqual(['فحص عام']);

  await press(t('records.deleteOf', { name: 'فحص عام' }));
  expect(screen.getByText(ar.records.deleteBody)).toBeTruthy();
  await press(ar.records.deleteConfirm);
  expect(await screen.findByText(ar.records.none)).toBeTruthy();
});

test('records that cannot be read (a project without them yet) leave the pet page as it was', async () => {
  const backend = newBackend();
  // The records functions are missing (PostgREST PGRST202, Postgres 42883): the only error that hides the section (Plan 18).
  const read = jest.spyOn(backend, 'petRecords').mockRejectedValue(new AppError('not_supported'));
  setMockParams({ id: LULU });
  await renderWithProviders(<PetEditor />, { backend, signedIn: true });
  await screen.findByLabelText(ar.pets.name);
  await waitFor(() => expect(read).toHaveBeenCalledWith(LULU));
  await waitFor(() => expect(screen.queryByText(ar.common.loading)).toBeNull());
  expect(screen.queryByText(ar.records.title)).toBeNull();
  expect(screen.getByRole('button', { name: ar.pets.save })).toBeTruthy();
});

test('a dropped connection keeps the section, with a retry', async () => {
  const backend = newBackend();
  const read = jest.spyOn(backend, 'petRecords').mockRejectedValueOnce(new AppError('network'));
  setMockParams({ id: RAAD });
  await renderWithProviders(<PetEditor />, { backend, signedIn: true });
  expect(await screen.findByText(ar.records.title)).toBeTruthy();
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  await press(ar.common.retry);
  expect(await screen.findByText('داء الكلب')).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(2);
});

// Plan 18: only missing functions hide the section; any other failure shows it with a retry.
test('any other failure to read the records keeps the section, with the error and a retry', async () => {
  for (const code of ['unknown', 'forbidden'] as const) {
    const backend = newBackend();
    const read = jest.spyOn(backend, 'petRecords').mockRejectedValueOnce(new AppError(code));
    setMockParams({ id: RAAD });
    const r = await renderWithProviders(<PetEditor />, { backend, signedIn: true });
    expect(await screen.findByText(ar.records.title)).toBeTruthy();
    expect(await screen.findByText(ar.errors[code])).toBeTruthy();
    await press(ar.common.retry);
    expect(await screen.findByText('داء الكلب')).toBeTruthy();
    expect(read).toHaveBeenCalledTimes(2);
    r.unmount();
  }
});

test('a record replaced by a later one of the same kind and name shows «استُبدل بسجل أحدث», muted, in place of its next due day', async () => {
  const backend = newBackend();
  await backend.verifyCode('+966500000001', '123456');
  // The same vaccine given again today, due in a year: the older record is replaced.
  await backend.savePetRecord(RAAD, { kind: 'vaccine', name: 'داء الكلب', givenOn: DAY, nextDue: addDays(DAY, 365) });
  await open(RAAD, backend);
  expect(screen.getByText(ar.records.replaced)).toBeTruthy();
  expect(screen.queryByText(t('records.dueLine', { date: date(addDays(DAY, 65)) }))).toBeNull();
  // The later one still shows its next due day in the primary colour.
  expect(screen.getByText(t('records.dueLine', { date: date(addDays(DAY, 365)) }))).toBeTruthy();
  expect(screen.getAllByText(ar.records.replaced)).toHaveLength(1);
});

test('a next due day that has passed is marked «فات موعده», muted', async () => {
  const backend = newBackend();
  await backend.verifyCode('+966500000001', '123456');
  await backend.savePetRecord(RAAD, { kind: 'treatment', name: 'Deworming', givenOn: addDays(DAY, -100), nextDue: addDays(DAY, -10) });
  await backend.savePetRecord(RAAD, { kind: 'checkup', name: 'فحص الأسنان', givenOn: addDays(DAY, -30), nextDue: DAY });
  await open(RAAD, backend);
  expect(screen.getAllByText(ar.records.overdue)).toHaveLength(1);
  expect(screen.getByText(t('records.dueLine', { date: date(addDays(DAY, -10)) }))).toBeTruthy();
  // due today is not overdue yet
  expect(screen.getByText(t('records.dueLine', { date: date(DAY) }))).toBeTruthy();
});

test("deleting a clinic's record names the clinic without assuming its gender: «أضاف هذا السجل: …»", () => {
  expect(t('records.deleteClinicBody', { clinic: 'عيادة رفيق البيطرية' })).toMatch(/^أضاف هذا السجل: عيادة رفيق البيطرية\./);
});

test('the record name is not autocorrected ("Rabies" was saved as "Raves"); the note is left to the keyboard', async () => {
  await open(RAAD);
  await press(ar.records.add);
  expectNoAutocorrect(screen.getByLabelText(ar.records.name));
  expect(screen.getByLabelText(ar.records.note).props.autoCorrect).toBeUndefined();
});

test("a field's error goes as soon as that field is changed, not at the next save", async () => {
  await open(RAAD);
  await press(ar.records.add);
  await press(ar.records.save);
  expect(screen.getByText(ar.errors.name_required)).toBeTruthy();
  expect(screen.getByText(ar.records.dateBad)).toBeTruthy();
  await type(ar.records.name, 'سعار');
  expect(screen.queryByText(ar.errors.name_required)).toBeNull();
  expect(screen.getByText(ar.records.dateBad)).toBeTruthy(); // another field's error stays
  await type(part(ar.records.date, ar.records.day), '١');
  expect(screen.queryByText(ar.records.dateBad)).toBeNull();

  await typeDate(ar.records.nextDue, '1', '1', '1448');
  await press(ar.records.save);
  expect(screen.getByText(ar.records.dateBad)).toBeTruthy();
  expect(screen.getByText(ar.records.dateHijri)).toBeTruthy();
  await press(ar.records.noDue); // a quick choice changes the field too
  expect(screen.queryByText(ar.records.dateHijri)).toBeNull();
  await press(ar.records.setToday);
  expect(screen.queryByText(ar.records.dateBad)).toBeNull();
});

test('a refused save says right above the buttons to check the fields above, until they are fixed', async () => {
  await open(RAAD);
  await press(ar.records.add);
  await press(ar.records.save);
  expectRightAbove(screen.getByText(ar.common.checkAbove), ar.records.save);
  await type(ar.records.name, 'سعار');
  expect(screen.getByText(ar.common.checkAbove)).toBeTruthy(); // the date is still wrong
  await press(ar.records.setToday);
  expect(screen.queryByText(ar.common.checkAbove)).toBeNull();
});
