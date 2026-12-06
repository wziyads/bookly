import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import type { BusinessDetail, ProfilePatch } from '@/data/types';
import { ar } from '@/i18n/ar';
import { AppError, type AppErrorCode } from '@/lib/errors';
import { clearDraft, getAttempt, getDraft, setDraft } from '@/state/draft';
import { qk } from '@/state/queries';
import { expectNoAutocorrect, memoryStorage, mockRouter, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

import { BookingFlow } from './BookingFlow';

const { ids } = SEED;
const SERVICE = ids.barberHaircut; // men's section, 30 minutes, staff 1 and 2
const BUSINESS = ids.barber;
const FIRST_TIME = '٩:٣٠ ص'; // the first slot today at 09:00 Riyadh (30 minutes lead)
const FIRST_START = '2026-11-22T06:30:00.000Z';
const RETURN_TO = `/book/${SERVICE}?businessId=${BUSINESS}&step=confirm`;
const SIGN_IN = `/(auth)/sign-in?returnTo=${encodeURIComponent(RETURN_TO)}`;
const FEMALE: ProfilePatch = { fullName: 'سارة', gender: 'female', consentedAt: '2026-11-01T00:00:00Z' };

const newBackend = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });

/** Renders the flow for a service; signed in as a man unless told otherwise. */
async function renderFlow(opts: {
  params?: Record<string, string>;
  signedIn?: boolean;
  profile?: ProfilePatch;
  patch?: (b: BusinessDetail) => BusinessDetail;
} = {}) {
  const backend = newBackend();
  if (opts.patch) {
    const original = backend.getBusiness.bind(backend);
    const patch = opts.patch;
    jest.spyOn(backend, 'getBusiness').mockImplementation(async (id) => patch(await original(id)));
  }
  const create = jest.spyOn(backend, 'createBooking');
  const slots = jest.spyOn(backend, 'slotsOnDate');
  setMockParams(opts.params ?? { serviceId: SERVICE, businessId: BUSINESS });
  const r = await renderWithProviders(<BookingFlow />, { backend, signedIn: opts.signedIn ?? true, profile: opts.profile });
  return { ...r, backend, create, slots };
}

const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const cont = () => press(ar.booking.continue);
const disabled = (name: string) => button(name).props.accessibilityState?.disabled === true;

async function whoAsMe() {
  await screen.findByText(ar.booking.steps.who);
  await fireEvent.press(screen.getByRole('radio', { name: ar.booking.me }));
  await cont();
}
async function staffAny() {
  await screen.findByText(ar.booking.steps.staff);
  await cont();
}
async function firstSlotToday() {
  await screen.findByText(ar.booking.steps.time);
  await press(ar.booking.today);
  await fireEvent.press(await screen.findByRole('button', { name: FIRST_TIME }));
  await cont();
  await screen.findByText(ar.booking.steps.confirm);
}
async function toConfirm() {
  await whoAsMe();
  await staffAny();
  await firstSlotToday();
}
async function guest(name: string, gender: 'male' | 'female', phone = '') {
  await screen.findByText(ar.booking.steps.who);
  await fireEvent.press(screen.getByRole('radio', { name: ar.booking.guest }));
  await fireEvent.changeText(screen.getByLabelText(ar.booking.guestName), name);
  await fireEvent.press(screen.getByRole('radio', { name: gender === 'male' ? ar.booking.male : ar.booking.female }));
  if (phone) await fireEvent.changeText(screen.getByLabelText(ar.booking.guestPhone), phone);
}
const completeDraft = () =>
  setDraft(SERVICE, { who: 'me', staffId: 'any', day: '2026-11-22', slot: { start: FIRST_START, end: '2026-11-22T07:00:00.000Z', staffIds: [ids.barberStaff1] } });

beforeEach(() => { jest.restoreAllMocks(); });

// ---- The brief's tests ----

test('books a slot for myself', async () => {
  const { create } = await renderFlow();
  await toConfirm();
  await press(ar.booking.confirm);
  expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
  expect(create).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith({ serviceId: SERVICE, start: FIRST_START });
  expect(getDraft(SERVICE).slot).toBeNull();
});

test('a double tap creates one booking', async () => {
  const { create } = await renderFlow();
  await toConfirm();
  const b = button(ar.booking.confirm);
  // Both presses reach the handler before React re-renders the button as loading.
  const tap = () => b.props.onClick({ nativeEvent: {}, persist() {} });
  await act(async () => { tap(); tap(); });
  expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
  expect(create).toHaveBeenCalledTimes(1);
});

test.each<AppErrorCode>(['staff_busy', 'no_room'])('a taken slot (%s) sends me back to pick a time with my choices kept', async (code) => {
  const { create, slots } = await renderFlow();
  await whoAsMe();
  await screen.findByText(ar.booking.steps.staff);
  await fireEvent.press(screen.getByRole('radio', { name: /محمد الحربي/ }));
  await cont();
  await firstSlotToday();
  create.mockRejectedValueOnce(new AppError(code));
  const before = slots.mock.calls.length;
  await press(ar.booking.confirm);

  expect(await screen.findByText(ar.errors[code])).toBeTruthy();
  expect(screen.getByText(ar.booking.steps.time)).toBeTruthy();
  expect(button(ar.booking.today).props.accessibilityState.selected).toBe(true);
  await waitFor(() => expect(slots.mock.calls.length).toBeGreaterThan(before));
  expect(slots).toHaveBeenLastCalledWith({ serviceId: SERVICE, day: '2026-11-22', gender: 'male', staffId: ids.barberStaff2 });
  expect(getDraft(SERVICE)).toMatchObject({ staffId: ids.barberStaff2, day: '2026-11-22', slot: null });
});

test('an expired session returns me to confirm after sign-in', async () => {
  const { create } = await renderFlow();
  await toConfirm();
  create.mockRejectedValueOnce(new AppError('auth_required'));
  await press(ar.booking.confirm);
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith(SIGN_IN));
  expect(mockRouter.replace).toHaveBeenCalledTimes(1);
  expect(mockRouter.push).not.toHaveBeenCalled();
  expect(create).toHaveBeenCalledTimes(1);
  expect(getDraft(SERVICE).day).toBe('2026-11-22');
  expect(getDraft(SERVICE).slot?.start).toBe(FIRST_START);
});

test('the sign-in detour end to end: walk signed out, sign in, come back to Confirm, book once', async () => {
  const backend = newBackend();
  const create = jest.spyOn(backend, 'createBooking');
  setMockParams({ serviceId: SERVICE, businessId: BUSINESS });
  const first = await renderWithProviders(<BookingFlow />, { backend });
  await whoAsMe();
  await screen.findByText(ar.booking.steps.staff);
  await fireEvent.press(screen.getByRole('radio', { name: /محمد الحربي/ }));
  await cont();
  await firstSlotToday();
  await fireEvent.changeText(screen.getByLabelText(ar.booking.notes), 'بدون ماكينة');
  await press(ar.booking.confirm);
  expect(mockRouter.replace).toHaveBeenCalledWith(SIGN_IN);
  expect(mockRouter.push).not.toHaveBeenCalled();
  await first.unmount();

  // Sign-in replaces itself with the return path; the flow mounts again, signed in and ready.
  setMockParams({ serviceId: SERVICE, businessId: BUSINESS, step: 'confirm' });
  await renderWithProviders(<BookingFlow />, { backend, signedIn: true });
  expect(await screen.findByText(ar.booking.steps.confirm)).toBeTruthy();
  expect(screen.getByText('محمد الحربي')).toBeTruthy();
  expect(screen.getByLabelText(ar.booking.notes).props.value).toBe('بدون ماكينة');
  await press(ar.booking.confirm);
  expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
  expect(create).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith({ serviceId: SERVICE, start: FIRST_START, staffId: ids.barberStaff2, notes: 'بدون ماكينة' });
});

test("booking for a woman on a men's service is stopped at the first step", async () => {
  await renderFlow();
  await guest('سارة', 'female');
  expect(screen.getByText(ar.errors.gender_section)).toBeTruthy();
  expect(disabled(ar.booking.continue)).toBe(true);
  await cont();
  expect(screen.queryByText(ar.booking.steps.staff)).toBeNull();
});

test('a guest phone in Arabic-Indic digits is sent normalised', async () => {
  const { create } = await renderFlow();
  await guest('  عبدالله  ', 'male', '٠٥٠١٢٣٤٥٦٧');
  await cont();
  await staffAny();
  await firstSlotToday();
  await press(ar.booking.confirm);
  await screen.findByText(ar.booking.doneTitle);
  expect(create).toHaveBeenCalledWith({ serviceId: SERVICE, start: FIRST_START, guest: { name: 'عبدالله', gender: 'male', phone: '+966501234567' } });
});

test('a bad guest phone blocks the step', async () => {
  await renderFlow();
  await guest('عبدالله', 'male', '123');
  await cont();
  expect(screen.getByText(ar.errors.invalid_phone)).toBeTruthy();
  expect(screen.queryByText(ar.booking.steps.staff)).toBeNull();
});

test('after a network error, an existing booking counts as success', async () => {
  const { create, backend } = await renderFlow();
  const myBookings = jest.spyOn(backend, 'myBookings');
  await toConfirm();
  // The booking is made, but the answer is lost on the way back.
  create.mockRestore();
  const realCreate = backend.createBooking.bind(backend);
  const lost = jest.spyOn(backend, 'createBooking').mockImplementationOnce(async (input) => {
    await realCreate(input);
    throw new AppError('network');
  });
  await press(ar.booking.confirm);
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  expect(screen.getByText(ar.booking.steps.confirm)).toBeTruthy();
  await press(ar.common.retry);
  expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
  expect(lost).toHaveBeenCalledTimes(1);
  expect(myBookings).toHaveBeenCalledWith(true);
  expect(getDraft(SERVICE).slot).toBeNull();
});

test('a signed-out customer reaches confirm and is sent to sign in', async () => {
  const { create, slots } = await renderFlow({ signedIn: false });
  await toConfirm();
  expect(slots).toHaveBeenCalledWith({ serviceId: SERVICE, day: '2026-11-22', gender: 'male' });
  await press(ar.booking.confirm);
  // Replaced, so no stale copy of this screen waits under sign-in.
  expect(mockRouter.replace).toHaveBeenCalledWith(SIGN_IN);
  expect(mockRouter.replace).toHaveBeenCalledTimes(1);
  expect(mockRouter.push).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
  expect(getDraft(SERVICE).slot?.start).toBe(FIRST_START);
});

test('day chips stop at the business limit', async () => {
  await renderFlow({ patch: (b) => ({ ...b, maxDaysAhead: 2 }) });
  await whoAsMe();
  await staffAny();
  await screen.findByText(ar.booking.steps.time);
  const days = screen.getByLabelText(ar.booking.days);
  expect(within(days).getAllByRole('button')).toHaveLength(3);
  expect(within(days).getByText(ar.booking.today)).toBeTruthy();
  expect(within(days).getByText(ar.booking.tomorrow)).toBeTruthy();
  // 2026-11-24 is a Tuesday.
  expect(within(days).getByText('الثلاثاء ٢٤')).toBeTruthy();
});

// ---- Rulings ----

describe('scroll position', () => {
  // A kept ScrollView keeps its offset; a fresh one starts at the top. The host scroll view's element is the same object while mounted and a new one after a remount.
  type Host = NonNullable<typeof screen.root>;
  const find = (el: Host | string): Host | null => {
    if (typeof el === 'string') return null;
    if (el.type === 'RCTScrollView') return el;
    for (const child of el.children) { const hit = find(child as Host | string); if (hit) return hit; }
    return null;
  };
  const scroller = () => find(screen.root as Host);

  test('the done view mounts a fresh scroll view', async () => {
    await renderFlow();
    await toConfirm();
    const onConfirm = scroller();
    await press(ar.booking.confirm);
    await screen.findByText(ar.booking.doneTitle);
    expect(scroller()).not.toBe(onConfirm);
  });

  test('each step mounts a fresh scroll view', async () => {
    await renderFlow();
    await screen.findByText(ar.booking.steps.who);
    const onWho = scroller();
    await fireEvent.press(screen.getByRole('radio', { name: ar.booking.me }));
    await cont();
    await screen.findByText(ar.booking.steps.staff);
    const onStaff = scroller();
    expect(onStaff).not.toBe(onWho);
    // Back lands on a fresh one too, not the old offset.
    await press(ar.booking.back);
    await screen.findByText(ar.booking.steps.who);
    expect(scroller()).not.toBe(onStaff);
  });
});

describe('opening the flow', () => {
  test('step=confirm with a complete draft opens on Confirm', async () => {
    completeDraft();
    await renderFlow({ params: { serviceId: SERVICE, businessId: BUSINESS, step: 'confirm' } });
    expect(await screen.findByText(ar.booking.steps.confirm)).toBeTruthy();
    expect(button(ar.booking.confirm)).toBeTruthy();
  });

  test('step=confirm without a slot opens on the Time step', async () => {
    setDraft(SERVICE, { day: '2026-11-22' });
    await renderFlow({ params: { serviceId: SERVICE, businessId: BUSINESS, step: 'confirm' } });
    expect(await screen.findByText(ar.booking.steps.time)).toBeTruthy();
  });

  test('step=confirm with an unfinished guest opens on the Who step', async () => {
    completeDraft();
    setDraft(SERVICE, { who: 'guest', guest: { name: '', gender: 'male', phone: '' } });
    await renderFlow({ params: { serviceId: SERVICE, businessId: BUSINESS, step: 'confirm' } });
    expect(await screen.findByText(ar.booking.steps.who)).toBeTruthy();
  });

  test('without step=confirm the flow starts at Who even with a draft', async () => {
    completeDraft();
    await renderFlow();
    expect(await screen.findByText(ar.booking.steps.who)).toBeTruthy();
  });

  test('a woman back from sign-in with a draft for a men\'s service is stopped at Who', async () => {
    completeDraft();
    await renderFlow({ params: { serviceId: SERVICE, businessId: BUSINESS, step: 'confirm' }, profile: FEMALE });
    expect(await screen.findByText(ar.errors.gender_section)).toBeTruthy();
    expect(screen.getByText(ar.booking.steps.who)).toBeTruthy();
    expect(disabled(ar.booking.continue)).toBe(true);
  });

  test('progress header names the step in Arabic-Indic digits', async () => {
    await renderFlow();
    expect(await screen.findByText('الخطوة ١ من ٤')).toBeTruthy();
    await whoAsMe();
    expect(screen.getByText('الخطوة ٢ من ٤')).toBeTruthy();
  });
});

describe('unavailable service', () => {
  const expectUnavailable = async () => {
    expect(await screen.findByText(ar.booking.unavailableTitle)).toBeTruthy();
    await press(ar.booking.backHome);
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  };
  test('no business id', async () => {
    await renderFlow({ params: { serviceId: SERVICE } });
    await expectUnavailable();
  });
  test('business not found', async () => {
    await renderFlow({ params: { serviceId: SERVICE, businessId: 'missing' } });
    await expectUnavailable();
  });
  test('service not in the business', async () => {
    await renderFlow({ params: { serviceId: SERVICE, businessId: ids.spa } });
    await expectUnavailable();
  });
  test('another failure shows a retry', async () => {
    const backend = newBackend();
    const get = jest.spyOn(backend, 'getBusiness').mockRejectedValueOnce(new AppError('network'));
    setMockParams({ serviceId: SERVICE, businessId: BUSINESS });
    await renderWithProviders(<BookingFlow />, { backend, signedIn: true });
    expect(await screen.findByText(ar.errors.network)).toBeTruthy();
    await press(ar.common.retry);
    expect(await screen.findByText(ar.booking.steps.who)).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(2);
  });
});

describe('who step', () => {
  test('a signed-out customer browses times with the service section gender', async () => {
    const { slots } = await renderFlow({
      signedIn: false,
      params: { serviceId: ids.spaWomen, businessId: ids.spa },
    });
    await whoAsMe();
    await staffAny();
    await screen.findByText(ar.booking.steps.time);
    await press(ar.booking.today);
    await waitFor(() => expect(slots).toHaveBeenCalledWith({ serviceId: ids.spaWomen, day: '2026-11-22', gender: 'female' }));
  });

  test('guest name: limited to 80, counted, required', async () => {
    await renderFlow();
    await screen.findByText(ar.booking.steps.who);
    await fireEvent.press(screen.getByRole('radio', { name: ar.booking.guest }));
    const name = screen.getByLabelText(ar.booking.guestName);
    expect(name.props.maxLength).toBe(80);
    expect(screen.getByText('٠/٨٠')).toBeTruthy();
    await fireEvent.changeText(name, 'سارة');
    expect(screen.getByText('٤/٨٠')).toBeTruthy();
    await fireEvent.changeText(name, '   ');
    await fireEvent.press(screen.getByRole('radio', { name: ar.booking.male }));
    await cont();
    expect(screen.getByText(ar.errors.name_required)).toBeTruthy();
    expect(screen.queryByText(ar.booking.steps.staff)).toBeNull();
  });

  test('guest gender has no default and is required', async () => {
    await renderFlow();
    await screen.findByText(ar.booking.steps.who);
    await fireEvent.press(screen.getByRole('radio', { name: ar.booking.guest }));
    expect(screen.getByRole('radio', { name: ar.booking.male }).props.accessibilityState.selected).toBe(false);
    expect(screen.getByRole('radio', { name: ar.booking.female }).props.accessibilityState.selected).toBe(false);
    await fireEvent.changeText(screen.getByLabelText(ar.booking.guestName), 'عبدالله');
    await cont();
    expect(screen.getByText(ar.booking.pickGender)).toBeTruthy();
    expect(screen.queryByText(ar.booking.steps.staff)).toBeNull();
  });
});

describe('staff step', () => {
  test('lists only staff who do the service; any is the default', async () => {
    await renderFlow({ params: { serviceId: ids.barberFull, businessId: BUSINESS } });
    await whoAsMe();
    await screen.findByText(ar.booking.steps.staff);
    expect(screen.getByRole('radio', { name: new RegExp(ar.booking.anyStaff) }).props.accessibilityState.selected).toBe(true);
    expect(screen.getByLabelText(ar.booking.steps.staff, { exact: true })).toBeTruthy();
    expect(screen.queryByText(ar.booking.anyStaffClinic)).toBeNull();
    expect(screen.getByRole('radio', { name: /خالد العتيبي/ })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: /محمد الحربي/ })).toBeNull();
  });

  test('a same-gender service lists only staff of the gender being served', async () => {
    await renderFlow({
      params: { serviceId: ids.spaMen, businessId: ids.spa },
      patch: (b) => ({
        ...b,
        staff: [...b.staff, { id: 'extra-woman', sectionId: ids.spaMenSection, sectionGender: 'male', name: 'هند السبيعي', title: 'مدلكة', gender: 'female', photoPath: null, serviceIds: [ids.spaMen] }],
      }),
    });
    await whoAsMe();
    await screen.findByText(ar.booking.steps.staff);
    expect(screen.getByRole('radio', { name: /سعد القحطاني/ })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: /هند السبيعي/ })).toBeNull();
  });

  test('a specific staff member filters the slot query and is sent', async () => {
    const { slots, create } = await renderFlow();
    await whoAsMe();
    await screen.findByText(ar.booking.steps.staff);
    await fireEvent.press(screen.getByRole('radio', { name: /خالد العتيبي/ }));
    await cont();
    await firstSlotToday();
    expect(slots).toHaveBeenCalledWith({ serviceId: SERVICE, day: '2026-11-22', gender: 'male', staffId: ids.barberStaff1 });
    expect(screen.getByText('خالد العتيبي')).toBeTruthy();
    await press(ar.booking.confirm);
    await screen.findByText(ar.booking.doneTitle);
    expect(create).toHaveBeenCalledWith({ serviceId: SERVICE, start: FIRST_START, staffId: ids.barberStaff1 });
  });
});

describe('time step', () => {
  test('the time step opens on today when today has a free time', async () => {
    await renderFlow();
    await whoAsMe();
    await staffAny();
    await screen.findByText(ar.booking.steps.time);
    expect(await screen.findByText(ar.booking.part.morning)).toBeTruthy();
    expect(screen.getByRole('button', { name: FIRST_TIME })).toBeTruthy();
    expect(screen.queryByText(ar.booking.pickDay)).toBeNull();
  });

  test('the time step opens on tomorrow when today has none left', async () => {
    const { backend } = await renderFlow();
    const real = newBackend(); // the same seed and clock, answering for the other days
    jest.spyOn(backend, 'slotsOnDate').mockImplementation(async (q) => (q.day === '2026-11-22' ? [] : real.slotsOnDate(q)));
    await whoAsMe();
    await staffAny();
    await screen.findByText(ar.booking.steps.time);
    expect(await screen.findByText(ar.booking.part.morning)).toBeTruthy();
    expect(getDraft(SERVICE).day).toBe('2026-11-23');
  });

  test('coming back from Confirm keeps the chosen day and does not probe again', async () => {
    const { slots } = await renderFlow();
    await whoAsMe();
    await staffAny();
    await screen.findByText(ar.booking.steps.time);
    await press(ar.booking.tomorrow);
    await fireEvent.press(await screen.findByRole('button', { name: FIRST_TIME }));
    await cont();
    await screen.findByText(ar.booking.steps.confirm);
    const before = slots.mock.calls.length;
    await press(ar.booking.back);
    await screen.findByText(ar.booking.steps.time);
    expect(getDraft(SERVICE).day).toBe('2026-11-23');
    expect(slots.mock.calls.slice(before).some((c) => c[0].day === '2026-11-22')).toBe(false);
  });

  test('slots are grouped under day-part headings and the selected day shows its dual date', async () => {
    await renderFlow();
    await whoAsMe();
    await staffAny();
    await screen.findByText(ar.booking.steps.time);
    expect(await screen.findByText(ar.booking.part.morning)).toBeTruthy();
    expect(screen.getByText(ar.booking.part.afternoon)).toBeTruthy();
    expect(screen.getByText(ar.booking.part.evening)).toBeTruthy();
    expect(screen.getByText(/٢٠٢٦/)).toBeTruthy();
  });

  test('a day with no slots suggests another day', async () => {
    const { backend } = await renderFlow();
    jest.spyOn(backend, 'slotsOnDate').mockResolvedValue([]);
    await whoAsMe();
    await staffAny();
    await screen.findByText(ar.booking.steps.time);
    await press(ar.booking.today);
    expect(await screen.findByText(ar.booking.noSlotsTitle)).toBeTruthy();
    expect(screen.getByText(ar.booking.noSlotsHint)).toBeTruthy();
  });
});

describe('confirm step', () => {
  test('the summary shows everything the customer commits to', async () => {
    await renderFlow();
    await toConfirm();
    expect(screen.getByText('صالون الأناقة للرجال')).toBeTruthy();
    expect(screen.getByText('قص شعر')).toBeTruthy();
    expect(screen.getByText(ar.booking.anyStaff)).toBeTruthy();
    expect(screen.getByText(ar.booking.summary.staff)).toBeTruthy();
    expect(screen.queryByText(ar.booking.summary.staffClinic)).toBeNull();
    expect(screen.getByText('٩:٣٠ ص – ١٠:٠٠ ص')).toBeTruthy();
    expect(screen.getByText(/٢٠٢٦/)).toBeTruthy();
    expect(screen.getByText('٣٠ ر.س')).toBeTruthy();
    expect(screen.getByText(ar.booking.vat)).toBeTruthy();
    expect(screen.getByText(ar.booking.payAtBusiness)).toBeTruthy();
    // 09:30 with the clock at 09:00 and 2 free hours: the free window is already over.
    expect(screen.getByText(ar.booking.lateOnBooking.replace('{{hours}}', 'ساعتين'))).toBeTruthy();
  });

  test('notes are limited to 500, counted, and sent trimmed', async () => {
    const { create } = await renderFlow();
    await toConfirm();
    const notes = screen.getByLabelText(ar.booking.notes);
    expect(notes.props.maxLength).toBe(500);
    expect(screen.getByText('٠/٥٠٠')).toBeTruthy();
    await fireEvent.changeText(notes, ' بدون ماكينة ');
    expect(screen.getByText('١٣/٥٠٠')).toBeTruthy();
    await press(ar.booking.confirm);
    await screen.findByText(ar.booking.doneTitle);
    expect(create).toHaveBeenCalledWith({ serviceId: SERVICE, start: FIRST_START, notes: 'بدون ماكينة' });
  });

  test.each<AppErrorCode>(['person_busy', 'booking_limit', 'gender_staff', 'gender_section', 'name_required', 'invalid_phone', 'too_long'])(
    '%s shows its message on Confirm and clears nothing',
    async (code) => {
      const { create } = await renderFlow();
      await toConfirm();
      create.mockRejectedValueOnce(new AppError(code));
      await press(ar.booking.confirm);
      expect(await screen.findByText(ar.errors[code])).toBeTruthy();
      expect(screen.getByText(ar.booking.steps.confirm)).toBeTruthy();
      expect(getDraft(SERVICE)).toMatchObject({ day: '2026-11-22', slot: { start: FIRST_START } });
      expect(mockRouter.push).not.toHaveBeenCalled();
      expect(disabled(ar.booking.confirm)).toBe(false);
    },
  );

  test('network retry books again when nothing was booked', async () => {
    const { create } = await renderFlow();
    await toConfirm();
    create.mockRejectedValueOnce(new AppError('network'));
    await press(ar.booking.confirm);
    await screen.findByText(ar.errors.network);
    await press(ar.common.retry);
    expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
    expect(create).toHaveBeenCalledTimes(2);
  });
});

describe('navigation', () => {
  test('back goes to the previous step, and leaves from the first', async () => {
    await renderFlow();
    await whoAsMe();
    await screen.findByText(ar.booking.steps.staff);
    await press(ar.booking.back);
    expect(screen.getByText(ar.booking.steps.who)).toBeTruthy();
    await press(ar.booking.back);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    mockRouter.canGoBack.mockReturnValue(false);
    await press(ar.booking.back);
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });

  test('Done has no way back to Confirm and opens the booking', async () => {
    await renderFlow();
    await toConfirm();
    await press(ar.booking.confirm);
    await screen.findByText(ar.booking.doneTitle);
    expect(screen.queryByRole('button', { name: ar.booking.back })).toBeNull();
    expect(screen.queryByRole('button', { name: ar.booking.confirm })).toBeNull();
    await press(ar.booking.viewBookings);
    expect(mockRouter.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/booking\/10000000-0000-4000-8000-\d{12}$/));
  });
});

// ---- Review round 1 ----

/** createBooking makes the booking but the answer is lost; later calls behave normally. */
function loseAnswer(backend: ReturnType<typeof newBackend>, create: jest.SpyInstance) {
  create.mockRestore();
  const real = backend.createBooking.bind(backend);
  return jest.spyOn(backend, 'createBooking').mockImplementationOnce(async (input) => {
    await real(input);
    throw new AppError('network');
  });
}

describe('never an empty step', () => {
  test('Confirm whose slot was cleared elsewhere shows the Time step', async () => {
    await renderFlow();
    await toConfirm();
    await act(async () => { setDraft(SERVICE, { slot: null }); });
    expect(screen.getByText(ar.booking.steps.time)).toBeTruthy();
    expect(screen.queryByRole('button', { name: ar.booking.confirm })).toBeNull();
  });

  test('Confirm whose draft was cleared by another screen does not stay blank', async () => {
    await renderFlow();
    await toConfirm();
    await act(async () => { clearDraft(SERVICE); });
    expect(screen.getByText(ar.booking.steps.time)).toBeTruthy();
    // With no day left, the step opens on the first day with a free time again.
    expect(await screen.findByText(ar.booking.part.morning)).toBeTruthy();
    expect(getDraft(SERVICE)).toMatchObject({ day: '2026-11-22', slot: null });
  });
});

describe('unconfirmed attempts', () => {
  test('nothing was booked: the next press checks, finds nothing, and books', async () => {
    const { create, backend } = await renderFlow();
    const myBookings = jest.spyOn(backend, 'myBookings');
    await toConfirm();
    create.mockRejectedValueOnce(new AppError('network'));
    await press(ar.booking.confirm);
    await screen.findByText(ar.errors.network);
    expect(getAttempt(SERVICE)).toMatchObject({ start: FIRST_START });
    // Leaving Confirm clears the message but not the record.
    await press(ar.booking.back);
    await cont();
    await screen.findByText(ar.booking.steps.confirm);
    expect(screen.queryByText(ar.errors.network)).toBeNull();
    await press(ar.booking.confirm);
    expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
    expect(myBookings).toHaveBeenCalledWith(true);
    expect(create).toHaveBeenCalledTimes(2);
    expect(getAttempt(SERVICE)).toBeNull();
  });

  test('went back, changed the slot, returned: the earlier booking counts and the new time is not booked', async () => {
    const r = await renderFlow();
    await toConfirm();
    const lost = loseAnswer(r.backend, r.create);
    await press(ar.booking.confirm);
    await screen.findByText(ar.errors.network);
    await press(ar.booking.back);
    await fireEvent.press(await screen.findByRole('button', { name: '١٠:٠٠ ص' }));
    await cont();
    await screen.findByText(ar.booking.steps.confirm);
    expect(screen.getByText('١٠:٠٠ ص – ١٠:٣٠ ص')).toBeTruthy();
    await press(ar.booking.confirm);

    expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
    expect(screen.getByText(ar.booking.earlierBooked)).toBeTruthy();
    expect(screen.getByText('٩:٣٠ ص – ١٠:٠٠ ص')).toBeTruthy();
    expect(lost).toHaveBeenCalledTimes(1);
    expect(await r.backend.myBookings(true)).toHaveLength(1);
    expect(getAttempt(SERVICE)).toBeNull();
    expect(getDraft(SERVICE).slot).toBeNull();
    expect(r.queryClient.getQueryState(qk.myBookingsList(true))?.isInvalidated).toBe(true);
  });

  test('the same slot: the retry finds it and says nothing about another time', async () => {
    const r = await renderFlow();
    await toConfirm();
    loseAnswer(r.backend, r.create);
    await press(ar.booking.confirm);
    await screen.findByText(ar.errors.network);
    await press(ar.common.retry);
    expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
    expect(screen.queryByText(ar.booking.earlierBooked)).toBeNull();
  });

  test('the check itself fails: the record is kept and the retry is offered again', async () => {
    const r = await renderFlow();
    await toConfirm();
    r.create.mockRejectedValueOnce(new AppError('network'));
    await press(ar.booking.confirm);
    await screen.findByText(ar.errors.network);
    const myBookings = jest.spyOn(r.backend, 'myBookings').mockRejectedValueOnce(new AppError('network'));
    await press(ar.common.retry);
    expect(await screen.findByText(ar.errors.network)).toBeTruthy();
    expect(r.create).toHaveBeenCalledTimes(1);
    expect(getAttempt(SERVICE)).not.toBeNull();
    await press(ar.common.retry);
    expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
    expect(myBookings).toHaveBeenCalledTimes(2);
    expect(r.create).toHaveBeenCalledTimes(2);
  });

  test('the record survives leaving the screen', async () => {
    const r = await renderFlow();
    await toConfirm();
    const lost = loseAnswer(r.backend, r.create);
    await press(ar.booking.confirm);
    await screen.findByText(ar.errors.network);
    await r.unmount();
    setMockParams({ serviceId: SERVICE, businessId: BUSINESS, step: 'confirm' });
    await renderWithProviders(<BookingFlow />, { backend: r.backend, signedIn: true });
    await screen.findByText(ar.booking.steps.confirm);
    await press(ar.booking.confirm);
    expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
    expect(lost).toHaveBeenCalledTimes(1);
  });
});

describe('stale drafts', () => {
  test('a saved day no longer offered is dropped with its slot', async () => {
    setDraft(SERVICE, { day: '2026-11-20', slot: { start: '2026-11-20T06:30:00.000Z', end: '2026-11-20T07:00:00.000Z', staffIds: [] } });
    await renderFlow({ params: { serviceId: SERVICE, businessId: BUSINESS, step: 'confirm' } });
    expect(await screen.findByText(ar.booking.steps.time)).toBeTruthy();
    // The dropped day is replaced by the first day with a free time, never the old one.
    expect(await screen.findByText(ar.booking.part.morning)).toBeTruthy();
    expect(getDraft(SERVICE)).toMatchObject({ day: '2026-11-22', slot: null });
  });

  test('a saved slot missing from the loaded list is dropped and Continue waits for a listed one', async () => {
    setDraft(SERVICE, { day: '2026-11-22', slot: { start: '2026-11-22T05:00:00.000Z', end: '2026-11-22T05:30:00.000Z', staffIds: [] } });
    await renderFlow();
    await whoAsMe();
    await staffAny();
    await screen.findByText(ar.booking.steps.time);
    await screen.findByRole('button', { name: FIRST_TIME });
    await waitFor(() => expect(getDraft(SERVICE).slot).toBeNull());
    expect(disabled(ar.booking.continue)).toBe(true);
    await press(FIRST_TIME);
    expect(disabled(ar.booking.continue)).toBe(false);
  });
});

test('Confirm while the session is still being read shows the button as busy', async () => {
  completeDraft();
  const backend = newBackend();
  let release: () => void = () => {};
  const original = backend.getProfile.bind(backend);
  jest.spyOn(backend, 'getProfile').mockImplementation(() => new Promise((resolve, reject) => {
    release = () => { original().then(resolve, reject); };
  }));
  const create = jest.spyOn(backend, 'createBooking');
  setMockParams({ serviceId: SERVICE, businessId: BUSINESS, step: 'confirm' });
  await renderWithProviders(<BookingFlow />, { backend, signedIn: true });
  await screen.findByText(ar.booking.steps.confirm);
  await press(ar.booking.confirm);
  expect(button(ar.booking.confirm).props.accessibilityState.busy).toBe(true);
  expect(mockRouter.push).not.toHaveBeenCalled();
  expect(mockRouter.replace).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
  await act(async () => { release(); });
  await waitFor(() => expect(button(ar.booking.confirm).props.accessibilityState.busy).toBe(false));
});

describe('accessibility', () => {
  test('errors announce themselves as alerts', async () => {
    const { create } = await renderFlow();
    await toConfirm();
    create.mockRejectedValueOnce(new AppError('person_busy'));
    await press(ar.booking.confirm);
    expect(within(await screen.findByRole('alert')).getByText(ar.errors.person_busy)).toBeTruthy();
  });

  test('the gender block on Who is an alert', async () => {
    await renderFlow();
    await guest('سارة', 'female');
    expect(within(screen.getByRole('alert')).getByText(ar.errors.gender_section)).toBeTruthy();
  });

  test('counters are read out in words', async () => {
    await renderFlow();
    await screen.findByText(ar.booking.steps.who);
    await fireEvent.press(screen.getByRole('radio', { name: ar.booking.guest }));
    await fireEvent.changeText(screen.getByLabelText(ar.booking.guestName), 'سارة');
    expect(screen.getByLabelText('٤ من ٨٠ حرفًا')).toBeTruthy();
  });
});

// ---- Review round 2 ----

describe('attempts are matched to the right person', () => {
  test('a self booking at the same time is not the guest booking that failed', async () => {
    const r = await renderFlow();
    await screen.findByText(ar.booking.steps.who);
    await r.backend.createBooking({ serviceId: SERVICE, start: FIRST_START }); // already booked for me at T
    await guest('عمر', 'male');
    await cont();
    await staffAny();
    await firstSlotToday();
    r.create.mockClear();
    r.create.mockRejectedValueOnce(new AppError('network')); // never reached the server
    await press(ar.booking.confirm);
    await screen.findByText(ar.errors.network);
    await press(ar.common.retry);

    expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
    expect(screen.queryByText(ar.booking.earlierBooked)).toBeNull();
    expect(r.create).toHaveBeenCalledTimes(2);
    expect(r.create).toHaveBeenLastCalledWith({ serviceId: SERVICE, start: FIRST_START, guest: { name: 'عمر', gender: 'male' } });
    const mine = await r.backend.myBookings(true);
    expect(mine.map((b) => (b.forSelf ? 'self' : b.personName)).sort()).toEqual(['self', 'عمر'].sort());
  });

  test('a guest booking that went through counts even after switching to me, and no self booking is made', async () => {
    const r = await renderFlow();
    await guest('عمر', 'male');
    await cont();
    await staffAny();
    await firstSlotToday();
    const lost = loseAnswer(r.backend, r.create);
    await press(ar.booking.confirm);
    await screen.findByText(ar.errors.network);

    await press(ar.booking.back); // time
    await press(ar.booking.back); // staff
    await press(ar.booking.back); // who
    await screen.findByText(ar.booking.steps.who);
    await fireEvent.press(screen.getByRole('radio', { name: ar.booking.me }));
    await cont();
    await staffAny();
    await firstSlotToday();
    await press(ar.booking.confirm);

    expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
    expect(screen.getByText(ar.booking.earlierBooked)).toBeTruthy();
    expect(screen.getByText('عمر')).toBeTruthy(); // the found booking's person, not "you"
    expect(screen.getByText('٩:٣٠ ص – ١٠:٠٠ ص')).toBeTruthy();
    expect(lost).toHaveBeenCalledTimes(1);
    const mine = await r.backend.myBookings(true);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ forSelf: false, personName: 'عمر' });
    expect(screen.getByText(mine[0].staffName)).toBeTruthy();
  });

  test('a different staff choice alone also gets the note', async () => {
    const r = await renderFlow();
    await toConfirm();
    loseAnswer(r.backend, r.create);
    await press(ar.booking.confirm);
    await screen.findByText(ar.errors.network);
    await press(ar.booking.back);
    await press(ar.booking.back);
    await screen.findByText(ar.booking.steps.staff);
    await fireEvent.press(screen.getByRole('radio', { name: /محمد الحربي/ }));
    await cont();
    await firstSlotToday();
    await press(ar.booking.confirm);
    expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
    expect(screen.getByText(ar.booking.earlierBooked)).toBeTruthy();
    expect(within(screen.getAllByRole('alert')[0]).getByText(ar.booking.earlierBooked)).toBeTruthy();
  });
});

test('a capped Time step still needs Continue after picking a slot', async () => {
  await renderFlow();
  await toConfirm();
  await act(async () => { setDraft(SERVICE, { slot: null }); });
  await screen.findByText(ar.booking.steps.time);
  await press(FIRST_TIME);
  expect(screen.getByText(ar.booking.steps.time)).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.booking.confirm })).toBeNull();
  await cont();
  expect(screen.getByText(ar.booking.steps.confirm)).toBeTruthy();
});

test('a refetch that removes my chosen time tells me it was taken', async () => {
  const r = await renderFlow();
  await whoAsMe();
  await staffAny();
  await screen.findByText(ar.booking.steps.time);
  await press(ar.booking.today);
  await fireEvent.press(await screen.findByRole('button', { name: FIRST_TIME }));
  expect(getDraft(SERVICE).slot?.start).toBe(FIRST_START);
  jest.spyOn(r.backend, 'slotsOnDate').mockResolvedValue([]);
  await act(async () => { await r.queryClient.invalidateQueries({ queryKey: qk.slots }); });
  expect(await screen.findByText(ar.errors.staff_busy)).toBeTruthy();
  expect(getDraft(SERVICE).slot).toBeNull();
  expect(disabled(ar.booking.continue)).toBe(true);
});

test("a guest's name is not autocorrected", async () => {
  await renderFlow();
  await screen.findByText(ar.booking.steps.who);
  await fireEvent.press(screen.getByRole('radio', { name: ar.booking.guest }));
  expectNoAutocorrect(screen.getByLabelText(ar.booking.guestName));
});

// Plan 50: coming back to the app refetches the business; a failed refetch must not throw the customer out of the step.
test('a failed refetch keeps the current step and what was chosen', async () => {
  const r = await renderFlow();
  await whoAsMe();
  await screen.findByText(ar.booking.steps.staff);
  jest.spyOn(r.backend, 'getBusiness').mockRejectedValue(new AppError('network'));
  await act(async () => { await r.queryClient.refetchQueries({ queryKey: qk.business(BUSINESS) }); await new Promise((res) => setTimeout(res, 10)); });
  expect(screen.getByText(ar.booking.steps.staff)).toBeTruthy();
  expect(screen.queryByText(ar.errors.network)).toBeNull();
});
