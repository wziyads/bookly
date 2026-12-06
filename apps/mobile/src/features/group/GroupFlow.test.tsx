import { fireEvent, screen, within } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import type { ProfilePatch } from '@/data/types';
import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { getGroupDraft } from '@/state/draft';
import { expectNoAutocorrect, memoryStorage, mockRouter, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

import { GroupFlow } from './GroupFlow';
import { GroupTimeStep } from './GroupTimeStep';

const { ids } = SEED;
const BUSINESS = ids.events; // women only; two artists do both services
const BRIDAL = 'مكياج عروس'; // 180 minutes, 1,500 SAR
const EVENING = 'مكياج سهرة'; // 90 minutes, 400 SAR
const TOMORROW = '2026-11-23';
const TEN = '١٠:٠٠ ص';
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+03:00`).toISOString();
const RETURN_TO = `/group/${BUSINESS}?step=confirm`;
const SIGN_IN = `/(auth)/sign-in?returnTo=${encodeURIComponent(RETURN_TO)}`;
const FEMALE: ProfilePatch = { fullName: 'سارة', gender: 'female', consentedAt: '2026-11-01T00:00:00Z' };
const progress = (n: string, total: string) => ar.booking.progress.replace('{{n}}', n).replace('{{total}}', total);
const ME = ar.booking.meName.replace('{{name}}', 'سارة');

const newBackend = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });

async function renderFlow(opts: { businessId?: string; profile?: ProfilePatch } = {}) {
  const backend = newBackend();
  const create = jest.spyOn(backend, 'createGroupBooking');
  const slots = jest.spyOn(backend, 'groupSlots');
  setMockParams({ businessId: opts.businessId ?? BUSINESS });
  const r = await renderWithProviders(<GroupFlow />, { backend, signedIn: true, profile: opts.profile ?? FEMALE });
  return { ...r, backend, create, slots };
}

const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const cont = () => press(ar.booking.continue);
const card = (n: number) => screen.getByTestId(`person-${n}`);
async function guestIn(n: number, name: string, service: string | null = EVENING, gender = ar.booking.female) {
  await fireEvent.changeText(within(card(n)).getByLabelText(ar.group.name), name);
  await fireEvent.press(within(card(n)).getByRole('radio', { name: gender }));
  if (service) await fireEvent.press(within(card(n)).getByRole('button', { name: service }));
}
async function people() {
  await screen.findByText(ar.group.steps.people);
  await fireEvent.press(within(card(1)).getByRole('button', { name: BRIDAL }));
  await guestIn(2, 'نورة');
  await cont();
}
async function timeTomorrow(label = TEN) {
  await screen.findByText(ar.group.steps.time);
  await press(ar.booking.tomorrow);
  await fireEvent.press(await screen.findByRole('button', { name: label }));
  await cont();
}
async function toConfirm() {
  await people();
  await screen.findByText(ar.group.steps.arrangement);
  await cont();
  await timeTomorrow();
  await screen.findByText(ar.group.steps.confirm);
}

beforeEach(() => { jest.restoreAllMocks(); });

test('the group time step opens on the first day where everyone fits', async () => {
  const { slots } = await renderFlow();
  await people();
  await screen.findByText(ar.group.steps.arrangement);
  await cont();
  await screen.findByText(ar.group.steps.time);
  // No day was tapped; the first day with starts is chosen and its times show.
  expect(await screen.findByText(ar.booking.part.afternoon)).toBeTruthy();
  expect(screen.queryByText(ar.booking.pickDay)).toBeNull();
  expect(getGroupDraft(BUSINESS).day).toBe('2026-11-22');
  // Probing stopped at the first day with starts.
  expect(slots.mock.calls.map((c) => c[0].day)).not.toContain(TOMORROW);
});

test('no probing while the people are not ready', async () => {
  const backend = newBackend();
  const slots = jest.spyOn(backend, 'groupSlots');
  const business = await backend.getBusiness(BUSINESS);
  await renderWithProviders(
    <GroupTimeStep business={business} query={null} day={null} start={null} notice={null} onDay={jest.fn()} onStart={jest.fn()} onStale={jest.fn()} onContinue={jest.fn()} />,
    { backend, signedIn: true, profile: FEMALE },
  );
  await new Promise((r) => setImmediate(r));
  expect(slots).not.toHaveBeenCalled();
  expect(screen.getByText(ar.booking.pickDay)).toBeTruthy();
});

test('a group together: each person and service, a time where everyone fits, the total, then booked as one', async () => {
  const { create, slots } = await renderFlow();
  await screen.findByText(ar.group.steps.people);
  expect(screen.getByText(progress('١', '٤'))).toBeTruthy();
  expect(within(card(1)).getByText(ME)).toBeTruthy();
  await people();

  await screen.findByText(ar.group.steps.arrangement);
  expect(screen.getByRole('radio', { name: ar.group.together }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByText(ar.group.togetherHint)).toBeTruthy();
  await cont();

  await timeTomorrow();
  expect(slots).toHaveBeenLastCalledWith({
    businessId: BUSINESS, day: TOMORROW, arrangement: 'together',
    people: [{ serviceId: ids.bridal, gender: 'female' }, { serviceId: ids.evening, gender: 'female' }],
  });

  await screen.findByText(ar.group.steps.confirm);
  expect(screen.getByText(ME)).toBeTruthy();
  expect(screen.getByText('نورة')).toBeTruthy();
  expect(screen.getByText(BRIDAL)).toBeTruthy();
  expect(screen.getByText(EVENING)).toBeTruthy();
  expect(screen.getByText(ar.group.together)).toBeTruthy();
  expect(screen.getByText('١٬٩٠٠ ر.س')).toBeTruthy();
  expect(screen.getByText(ar.booking.payAtBusiness)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(ar.booking.notes), 'بوابة ٢');
  await press(ar.group.confirm);

  expect(await screen.findByText(ar.group.doneTitle)).toBeTruthy();
  expect(create).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith({
    businessId: BUSINESS, start: at(TOMORROW, '10:00'), arrangement: 'together', notes: 'بوابة ٢',
    people: [{ serviceId: ids.bridal, name: 'سارة', gender: 'female', self: true }, { serviceId: ids.evening, name: 'نورة', gender: 'female', self: false }],
  });
  await press(ar.booking.viewBookings);
  expect(mockRouter.replace).toHaveBeenCalledWith('/bookings');
});

test('one after another: the times change with the arrangement, and three people together need three artists', async () => {
  const { slots } = await renderFlow();
  await screen.findByText(ar.group.steps.people);
  await press(ar.group.add);
  await fireEvent.press(within(card(1)).getByRole('button', { name: EVENING }));
  await guestIn(2, 'نورة');
  await guestIn(3, 'ريم');
  await cont();
  await screen.findByText(ar.group.steps.arrangement);
  await cont();
  await screen.findByText(ar.group.steps.time);
  await press(ar.booking.tomorrow);
  expect(await screen.findByText(ar.group.noTimesTitle)).toBeTruthy();
  expect(screen.getByText(ar.group.noTimesTogether)).toBeTruthy();
  await press(ar.booking.back);
  await fireEvent.press(await screen.findByRole('radio', { name: ar.group.sequence }));
  expect(screen.getByText(ar.group.sequenceHint)).toBeTruthy();
  await cont();
  await screen.findByText(ar.group.steps.time);
  expect(await screen.findByRole('button', { name: TEN })).toBeTruthy();
  expect(slots).toHaveBeenLastCalledWith(expect.objectContaining({ arrangement: 'sequence', day: TOMORROW }));
});

test('the people step asks for every name, gender and service, and refuses a name used twice', async () => {
  await renderFlow();
  await screen.findByText(ar.group.steps.people);
  expect(within(card(2)).getByText(ar.group.pickGenderFirst)).toBeTruthy();
  await cont();
  expect(screen.queryByText(ar.group.steps.arrangement)).toBeNull();
  expect(within(card(1)).getByText(ar.group.pickService)).toBeTruthy();
  expect(within(card(2)).getByText(ar.errors.name_required)).toBeTruthy();
  expect(within(card(2)).getByText(ar.booking.pickGender)).toBeTruthy();

  // A man for a women-only business finds no service to pick.
  await guestIn(2, 'عمر', null, ar.booking.male);
  expect(within(card(2)).getByText(ar.group.noServices)).toBeTruthy();

  await fireEvent.press(within(card(1)).getByRole('button', { name: BRIDAL }));
  await guestIn(2, ' سارة ', EVENING); // the same name as mine
  await cont();
  expect(within(card(2)).getByText(ar.group.duplicateName)).toBeTruthy();
  expect(screen.queryByText(ar.group.steps.arrangement)).toBeNull();
  await guestIn(2, 'نورة', null);
  await cont();
  expect(await screen.findByText(ar.group.steps.arrangement)).toBeTruthy();
});

test('a man at a women-only business books for others: "me" starts off, and he is told why if he turns it on', async () => {
  await renderFlow({ profile: { fullName: 'سالم', gender: 'male', consentedAt: '2026-11-01T00:00:00Z' } });
  await screen.findByText(ar.group.steps.people);
  expect(within(card(1)).getByRole('switch').props.value).toBe(false);
  expect(within(card(1)).getByLabelText(ar.group.name)).toBeTruthy();
  await guestIn(1, 'نورة', BRIDAL);
  expect(within(card(1)).getByLabelText(ar.group.name).props.value).toBe('نورة');
  await fireEvent(within(card(2)).getByRole('switch'), 'valueChange', true);
  expect(within(card(2)).getByRole('switch').props.value).toBe(true);
  expect(within(card(2)).getByText(ar.group.noServices)).toBeTruthy();
});

test('up to six people, down to two, and only one of them is me', async () => {
  await renderFlow();
  await screen.findByText(ar.group.steps.people);
  expect(screen.queryByRole('button', { name: ar.group.removeA11y.replace('{{n}}', '١') })).toBeNull();
  for (let i = 0; i < 4; i++) await press(ar.group.add);
  expect(card(6)).toBeTruthy();
  expect(button(ar.group.add).props.accessibilityState.disabled).toBe(true);
  expect(screen.getByText(ar.group.max)).toBeTruthy();

  await fireEvent(within(card(3)).getByRole('switch'), 'valueChange', true);
  expect(within(card(1)).getByRole('switch').props.value).toBe(false);
  expect(within(card(3)).getByText(ME)).toBeTruthy();
  expect(within(card(1)).getByLabelText(ar.group.name)).toBeTruthy();

  for (const n of ['٦', '٥', '٤', '٣']) await press(ar.group.removeA11y.replace('{{n}}', n));
  expect(screen.queryByTestId('person-3')).toBeNull();
  expect(screen.queryByRole('button', { name: ar.group.removeA11y.replace('{{n}}', '٢') })).toBeNull();
  expect(getGroupDraft(BUSINESS).people).toHaveLength(2);
});

test('signed out: confirming goes to sign-in and comes back to Confirm with the group kept, booked once', async () => {
  const backend = newBackend();
  const create = jest.spyOn(backend, 'createGroupBooking');
  setMockParams({ businessId: BUSINESS });
  const first = await renderWithProviders(<GroupFlow />, { backend });
  await screen.findByText(ar.group.steps.people);
  expect(within(card(1)).getByText(ar.booking.meSignedOut)).toBeTruthy();
  await toConfirmSignedOut();
  await press(ar.group.confirm);
  expect(mockRouter.replace).toHaveBeenCalledWith(SIGN_IN);
  expect(create).not.toHaveBeenCalled();
  await first.unmount();

  setMockParams({ businessId: BUSINESS, step: 'confirm' });
  await renderWithProviders(<GroupFlow />, { backend, signedIn: true, profile: FEMALE });
  expect(await screen.findByText(ar.group.steps.confirm)).toBeTruthy();
  expect(screen.getByText(ME)).toBeTruthy();
  await press(ar.group.confirm);
  expect(await screen.findByText(ar.group.doneTitle)).toBeTruthy();
  expect(create).toHaveBeenCalledTimes(1);

  async function toConfirmSignedOut() {
    await fireEvent.press(within(card(1)).getByRole('button', { name: BRIDAL }));
    await guestIn(2, 'نورة');
    await cont();
    await screen.findByText(ar.group.steps.arrangement);
    await cont();
    await timeTomorrow();
    await screen.findByText(ar.group.steps.confirm);
  }
});

test('refusals go back to the step they belong to: a taken time to Time, a name used twice to People; the rest stay on Confirm', async () => {
  const { create } = await renderFlow();
  await toConfirm();
  create.mockRejectedValueOnce(new AppError('staff_busy'));
  await press(ar.group.confirm);
  expect(await screen.findByText(ar.group.steps.time)).toBeTruthy();
  expect(screen.getByText(ar.group.errors.staff_busy)).toBeTruthy();
  expect(getGroupDraft(BUSINESS).start).toBeNull();

  await fireEvent.press(await screen.findByRole('button', { name: '١١:٠٠ ص' }));
  await cont();
  await screen.findByText(ar.group.steps.confirm);
  create.mockRejectedValueOnce(new AppError('duplicate'));
  await press(ar.group.confirm);
  expect(await screen.findByText(ar.group.steps.people)).toBeTruthy();
  expect(screen.getByText(ar.group.errors.duplicate)).toBeTruthy();

  await cont();
  await screen.findByText(ar.group.steps.arrangement);
  await cont();
  await screen.findByText(ar.group.steps.time);
  await cont();
  await screen.findByText(ar.group.steps.confirm);
  create.mockRejectedValueOnce(new AppError('booking_limit'));
  await press(ar.group.confirm);
  expect(await screen.findByText(ar.errors.booking_limit)).toBeTruthy();
  expect(screen.getByText(ar.group.steps.confirm)).toBeTruthy();
});

test('a lost connection is checked before booking again: the group made meanwhile is shown, not booked twice', async () => {
  const backend = newBackend();
  const original = backend.createGroupBooking.bind(backend);
  const create = jest.spyOn(backend, 'createGroupBooking').mockImplementationOnce(async (input) => {
    await original(input); // the request arrived, the answer was lost
    throw new AppError('network');
  });
  setMockParams({ businessId: BUSINESS });
  await renderWithProviders(<GroupFlow />, { backend, signedIn: true, profile: FEMALE });
  await toConfirm();
  await press(ar.group.confirm);
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  await press(ar.group.confirm);
  expect(await screen.findByText(ar.group.doneTitle)).toBeTruthy();
  expect(create).toHaveBeenCalledTimes(1);
  expect((await backend.myBookings(true)).filter((b) => b.groupId)).toHaveLength(2);
});

test('a business that takes no groups says so', async () => {
  await renderFlow({ businessId: ids.barber });
  expect(await screen.findByText(ar.group.unavailableTitle)).toBeTruthy();
});

test("a person's name in the group is not autocorrected", async () => {
  await renderFlow();
  await screen.findByText(ar.group.steps.people);
  expectNoAutocorrect(within(card(2)).getByLabelText(ar.group.name));
});
