import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import { ar } from '@/i18n/ar';
import { dualDate } from '@/lib/dates';
import { AppError } from '@/lib/errors';
import { getVenueDraft } from '@/state/draft';
import { memoryStorage, mockRouter, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

import { VenueFlow } from './VenueFlow';

// Plan 17: date → session → sections → guests → add-ons → terms → summary → confirm, at the demo venue. 2026-11-22 is a
// Sunday; the 26th a Thursday (weekend prices; someone holds the women's section that evening, which the full day overlaps).
const { ids } = SEED;
const VENUE = ids.venue;
const THU = '2026-11-26';
const TUE = '2026-11-24';
const fill = (s: string, vars: Record<string, string>) => Object.entries(vars).reduce((x, [k, v]) => x.replace(`{{${k}}}`, v), s);
const EVENING = fill(ar.venue.sessionA11y, { name: 'سهرة', time: fill(ar.venue.sessionTime, { start: '٧:٠٠ م', end: '١:٠٠ ص' }) });
const FULL_DAY = fill(ar.venue.sessionA11y, { name: 'يوم كامل', time: fill(ar.venue.sessionTime, { start: '٨:٠٠ ص', end: '١١:٠٠ م' }) });
const RETURN_TO = `/venue/${VENUE}?step=summary`;

const newBackend = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
async function renderFlow(opts: { signedIn?: boolean; step?: string } = {}) {
  const backend = newBackend();
  const create = jest.spyOn(backend, 'createVenueBooking');
  const avail = jest.spyOn(backend, 'venueAvailability');
  setMockParams({ businessId: VENUE, ...(opts.step ? { step: opts.step } : null) });
  const r = await renderWithProviders(<VenueFlow />, { backend, signedIn: opts.signedIn ?? true });
  return { ...r, backend, create, avail };
}
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const cont = () => press(ar.booking.continue);

async function toSummary() {
  await screen.findByText(ar.venue.steps.date);
  await fireEvent.press(screen.getByTestId(`day-${THU}`));
  await cont();
  await screen.findByText(ar.venue.steps.session);
  await fireEvent.press(await screen.findByRole('radio', { name: EVENING }));
  await cont();
  await screen.findByText(ar.venue.steps.sections);
  await fireEvent.press(screen.getByRole('checkbox', { name: new RegExp(ar.venue.section.male) }));
  await cont();
  await screen.findByText(ar.venue.steps.guests);
  await fireEvent.changeText(screen.getByLabelText(ar.venue.guestsLabel), '٢٥٠');
  await cont();
  await screen.findByText(ar.venue.steps.addons);
  await fireEvent.press(screen.getByRole('checkbox', { name: /نظام صوت وإضاءة/ }));
  await cont();
  await screen.findByText(fill(ar.venue.steps.terms, { place: 'القاعة' }));
  await fireEvent(screen.getByRole('switch'), 'valueChange', true);
  await cont();
  await screen.findByText(ar.venue.steps.summary);
}

beforeEach(() => { jest.restoreAllMocks(); });

test('the whole flow: a date in both calendars, a free session and section, guests, an add-on, the terms, the price lines, then booked', async () => {
  const { create } = await renderFlow();
  await screen.findByText(ar.venue.steps.date);
  // Today cannot be picked (the date must be after today); the calendar names both calendars.
  expect(screen.getByTestId('day-2026-11-22').props.accessibilityState.disabled).toBe(true);
  expect(screen.getByText(ar.venue.weekendLegend)).toBeTruthy();
  expect(button(ar.booking.continue).props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(screen.getByTestId(`day-${THU}`));
  expect(screen.getByTestId(`day-${THU}`).props.accessibilityState.selected).toBe(true);
  await cont();

  // Sessions: the evening ends the next day; each section's price that Thursday and whether it is free.
  await screen.findByText(ar.venue.steps.session);
  // By start time, as the server orders them: the full day (8 am) first, then the evening (7 pm).
  const evening = await screen.findByTestId('session-1');
  expect(within(evening).getByText(ar.venue.nextDay)).toBeTruthy();
  expect(within(evening).getAllByText(ar.venue.kind.weekend).length).toBe(2);
  expect(within(evening).getByText('٧٬٠٠٠ ر.س')).toBeTruthy();
  expect(within(evening).getByText(ar.venue.free)).toBeTruthy();
  expect(within(evening).getByText(ar.venue.taken)).toBeTruthy();
  const full = screen.getByTestId('session-0');
  expect(within(full).queryByText(ar.venue.nextDay)).toBeNull();
  expect(within(full).getByText(ar.venue.taken)).toBeTruthy(); // the women's full day overlaps the taken evening
  await fireEvent.press(screen.getByRole('radio', { name: EVENING }));
  await cont();

  // Only the free sections of that session can be chosen.
  await screen.findByText(ar.venue.steps.sections);
  expect(screen.queryByRole('checkbox', { name: new RegExp(ar.venue.section.female) })).toBeNull();
  await fireEvent.press(screen.getByRole('checkbox', { name: new RegExp(ar.venue.section.male) }));
  await cont();

  // At most the chosen sections' capacity.
  await screen.findByText(ar.venue.steps.guests);
  expect(screen.getByText(fill(ar.venue.guestsMax, { guests: '٣٠٠ ضيف' }))).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(ar.venue.guestsLabel), '301');
  expect(screen.getByText(fill(ar.venue.guestsOver, { guests: '٣٠٠ ضيف' }))).toBeTruthy();
  expect(button(ar.booking.continue).props.accessibilityState.disabled).toBe(true);
  await fireEvent.changeText(screen.getByLabelText(ar.venue.guestsLabel), '٢٥٠');
  await cont();

  // Add-ons, per booking or per guest (the per-guest one shows its amount for the guests).
  await screen.findByText(ar.venue.steps.addons);
  expect(screen.getByText(fill(ar.venue.addonTotal, { amount: '٦٬٢٥٠ ر.س', guests: '٢٥٠ ضيفًا' }))).toBeTruthy();
  await fireEvent.press(screen.getByRole('checkbox', { name: /نظام صوت وإضاءة/ }));
  await cont();

  // The terms: the full text can be read; continuing needs the acceptance.
  await screen.findByText(fill(ar.venue.steps.terms, { place: 'القاعة' }));
  expect(screen.queryByText(/يُمنع التدخين/)).toBeNull();
  await press(ar.venue.showTerms);
  expect(screen.getByText(/يُمنع التدخين/)).toBeTruthy();
  expect(button(ar.booking.continue).props.accessibilityState.disabled).toBe(true);
  await fireEvent(screen.getByRole('switch', { name: fill(ar.venue.accept, { place: 'القاعة', version: fill(ar.venue.termsVersion, { n: '١' }) }) }), 'valueChange', true);
  await cont();

  // The summary: the price lines, the total with the VAT label, pay at the venue.
  await screen.findByText(ar.venue.steps.summary);
  expect(screen.getByText(fill(ar.venue.lineSection, { section: ar.venue.section.male, kind: ar.venue.kind.weekend }))).toBeTruthy();
  expect(screen.getByText(fill(ar.venue.lineAddon, { name: 'نظام صوت وإضاءة', qty: '١' }))).toBeTruthy();
  expect(screen.getByText('٨٬٥٠٠ ر.س')).toBeTruthy();
  expect(screen.getAllByText(ar.booking.vat).length).toBeGreaterThan(0);
  expect(screen.getByText(fill(ar.venue.payAtVenue, { place: 'القاعة' }))).toBeTruthy();
  expect(screen.getByText(ar.venue.nextDay)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(fill(ar.venue.notes, { place: 'القاعة' })), 'زفاف');
  await press(ar.venue.confirm);

  expect(await screen.findByText(ar.venue.doneTitle)).toBeTruthy();
  expect(create).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith({
    businessId: VENUE, day: THU, sessionId: ids.venueEvening, sectionIds: [ids.venueMen], guests: 250, addonIds: [ids.venueSound],
    termsId: ids.venueTerms, notes: 'زفاف', expectedTotal: 8500,
  });
  expect(getVenueDraft(VENUE).sessionId).toBeNull();
  await press(ar.booking.viewBookings);
  expect(mockRouter.replace).toHaveBeenCalledWith('/bookings');
});

test('a section taken meanwhile sends the customer back to the sessions, reloaded', async () => {
  const { create, avail } = await renderFlow();
  await toSummary();
  create.mockRejectedValueOnce(new AppError('section_busy'));
  const calls = avail.mock.calls.length;
  await press(ar.venue.confirm);
  expect(await screen.findByText(ar.venue.steps.session)).toBeTruthy();
  expect(screen.getByText(ar.venue.notice.section_busy)).toBeTruthy();
  await waitFor(() => expect(avail.mock.calls.length).toBeGreaterThan(calls));
  expect(getVenueDraft(VENUE)).toMatchObject({ sessionId: null, sectionIds: [] });
  expect(screen.getByRole('radio', { name: FULL_DAY })).toBeTruthy();
});

test('a changed price keeps the customer on the summary with the fresh price; changed terms go back to the terms', async () => {
  const { create, avail } = await renderFlow();
  await toSummary();
  // The venue raised the evening price meanwhile.
  avail.mockImplementation(async () => (await newBackend().venueAvailability(VENUE, THU))
    .map((r) => (r.sessionId === ids.venueEvening && r.sectionId === ids.venueMen ? { ...r, price: 7500 } : r)));
  create.mockRejectedValueOnce(new AppError('price_changed'));
  await press(ar.venue.confirm);
  expect(await screen.findByText(ar.venue.notice.price_changed)).toBeTruthy();
  expect(screen.getByText(ar.venue.steps.summary)).toBeTruthy();
  expect(await screen.findByText('٩٬٠٠٠ ر.س')).toBeTruthy();

  create.mockRejectedValueOnce(new AppError('terms_changed'));
  await press(ar.venue.confirm);
  expect(await screen.findByText(fill(ar.venue.steps.terms, { place: 'القاعة' }))).toBeTruthy();
  expect(screen.getByText(fill(ar.venue.notice.terms_changed, { place: 'القاعة' }))).toBeTruthy();
  expect(screen.getByRole('switch').props.accessibilityState.checked).toBe(false);
  expect(getVenueDraft(VENUE).termsId).toBeNull();
});

test('a customer who is not signed in goes to sign in from the summary and comes back to it', async () => {
  const { create } = await renderFlow({ signedIn: false });
  await toSummary();
  await press(ar.venue.confirm);
  expect(mockRouter.replace).toHaveBeenCalledWith(`/(auth)/sign-in?returnTo=${encodeURIComponent(RETURN_TO)}`);
  expect(create).not.toHaveBeenCalled();
});

// Plan 31: the customer retried with another date after a lost answer, and the first request had gone through.
test('an earlier request that went through: the done card is the booking that exists, never the new draft', async () => {
  const { backend, create } = await renderFlow();
  await toSummary();
  // The request reaches the server; its answer is lost.
  create.mockRestore();
  const real = backend.createVenueBooking.bind(backend);
  const lost = jest.spyOn(backend, 'createVenueBooking').mockImplementationOnce(async (input) => {
    await real(input);
    throw new AppError('network');
  });
  await press(ar.venue.confirm);
  // The day is read again: the section is now held (by this very booking), so the flow goes back to the sessions.
  await screen.findByText(ar.venue.steps.session);

  // Back to the date: the Tuesday before, and fewer guests.
  await press(ar.booking.back);
  await screen.findByText(ar.venue.steps.date);
  await fireEvent.press(screen.getByTestId(`day-${TUE}`));
  await cont();
  await fireEvent.press(await screen.findByRole('radio', { name: EVENING }));
  await cont();
  await screen.findByText(ar.venue.steps.sections);
  await fireEvent.press(screen.getByRole('checkbox', { name: new RegExp(ar.venue.section.male) }));
  await cont();
  await screen.findByText(ar.venue.steps.guests);
  await fireEvent.changeText(screen.getByLabelText(ar.venue.guestsLabel), '١٠٠');
  await cont();
  await screen.findByText(ar.venue.steps.addons);
  await cont();
  await cont();
  await screen.findByText(ar.venue.steps.summary);
  expect(screen.getByText(dualDate(TUE, 'ar', true))).toBeTruthy();
  await press(ar.venue.confirm);

  expect(await screen.findByText(ar.venue.doneTitle)).toBeTruthy();
  expect(screen.getByText(ar.venue.earlierBooked)).toBeTruthy();
  // What was booked: Thursday, 250 guests, Thursday's price. Not Tuesday, not 100 guests.
  expect(screen.getByText(dualDate(THU, 'ar', true))).toBeTruthy();
  expect(screen.queryByText(dualDate(TUE, 'ar', true))).toBeNull();
  expect(screen.getByText('٢٥٠ ضيفًا')).toBeTruthy();
  expect(screen.queryByText('١٠٠ ضيف')).toBeNull();
  expect(screen.getAllByText('٨٬٥٠٠ ر.س').length).toBeGreaterThan(0);
  expect(screen.getByText(fill(ar.venue.sessionTime, { start: '٧:٠٠ م', end: '١:٠٠ ص' }))).toBeTruthy(); // Riyadh wall times
  expect(screen.getByText(ar.venue.nextDay)).toBeTruthy();
  expect(lost).toHaveBeenCalledTimes(1);
  const mine = await backend.myVenueBookings(true);
  expect(mine.map((b) => b.day)).toEqual([THU]);
});

test('found on the same date and session but with other guests: the notice says the card is the earlier booking', async () => {
  const { backend, create, avail } = await renderFlow();
  await toSummary();
  // The day's sessions as read from elsewhere (a stale read): the section still shows free, so the customer stays here.
  avail.mockImplementation(async (id, day) => newBackend().venueAvailability(id, day));
  create.mockRestore();
  const real = backend.createVenueBooking.bind(backend);
  jest.spyOn(backend, 'createVenueBooking').mockImplementationOnce(async (input) => {
    await real(input);
    throw new AppError('network');
  });
  await press(ar.venue.confirm);
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  for (let i = 0; i < 3; i++) await press(ar.booking.back); // terms, add-ons, guests
  await screen.findByText(ar.venue.steps.guests);
  await fireEvent.changeText(screen.getByLabelText(ar.venue.guestsLabel), '١٠٠');
  for (let i = 0; i < 3; i++) await cont();
  await screen.findByText(ar.venue.steps.summary);
  await press(ar.venue.confirm);

  expect(await screen.findByText(ar.venue.doneTitle)).toBeTruthy();
  // The venue's own wording: the choice was not booked, not "the new time" (the time is the same).
  expect(screen.getByText(ar.venue.earlierBooked)).toBeTruthy();
  expect(screen.queryByText(ar.booking.earlierBooked)).toBeNull();
  expect(screen.getByText('٢٥٠ ضيفًا')).toBeTruthy();
  expect(screen.queryByText('١٠٠ ضيف')).toBeNull();
  expect(await backend.myVenueBookings(true)).toHaveLength(1);
});

test('a booking already held for other sections that night is not taken for a lost request: it is sent again', async () => {
  const { backend, create } = await renderFlow();
  // The customer already holds the men's section on Tuesday evening.
  const menPrice = (await backend.venueAvailability(VENUE, TUE)).find((r) => r.sessionId === ids.venueEvening && r.sectionId === ids.venueMen)?.price ?? 0;
  await backend.createVenueBooking({ businessId: VENUE, day: TUE, sessionId: ids.venueEvening, sectionIds: [ids.venueMen], guests: 100, addonIds: [],
    termsId: ids.venueTerms, expectedTotal: menPrice });
  create.mockClear();
  // Now the women's section that same evening; the first request never reaches the server.
  await screen.findByText(ar.venue.steps.date);
  await fireEvent.press(screen.getByTestId(`day-${TUE}`));
  await cont();
  await fireEvent.press(await screen.findByRole('radio', { name: EVENING }));
  await cont();
  await screen.findByText(ar.venue.steps.sections);
  await fireEvent.press(screen.getByRole('checkbox', { name: new RegExp(ar.venue.section.female) }));
  await cont();
  await screen.findByText(ar.venue.steps.guests);
  await fireEvent.changeText(screen.getByLabelText(ar.venue.guestsLabel), '١٠٠');
  await cont();
  await screen.findByText(ar.venue.steps.addons);
  await cont();
  await screen.findByText(fill(ar.venue.steps.terms, { place: 'القاعة' }));
  await fireEvent(screen.getByRole('switch'), 'valueChange', true);
  await cont();
  await screen.findByText(ar.venue.steps.summary);
  create.mockRejectedValueOnce(new AppError('network'));
  await press(ar.venue.confirm);
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  await press(ar.venue.confirm);

  expect(await screen.findByText(ar.venue.doneTitle)).toBeTruthy();
  expect(create).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(ar.venue.earlierBooked)).toBeNull();
  expect(screen.getByText(ar.venue.section.female)).toBeTruthy();
  const mine = await backend.myVenueBookings(true);
  expect(mine).toHaveLength(2);
});

test('other refusals stay on the summary in plain words', async () => {
  const { create } = await renderFlow();
  await toSummary();
  create.mockRejectedValueOnce(new AppError('booking_limit'));
  await press(ar.venue.confirm);
  expect(await screen.findByText(ar.errors.booking_limit)).toBeTruthy();
  expect(screen.getByText(ar.venue.steps.summary)).toBeTruthy();
});
