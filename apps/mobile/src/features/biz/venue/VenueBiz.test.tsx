import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { Calendar } from '@/features/biz/calendar/Calendar';
import { Manage } from '@/features/biz/editors/Manage';
import { BizGate } from '@/features/biz/BizGate';
import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { DEMO_USER, demoOwner, renderInBusiness } from '@/test/biz';
import { expectNoAutocorrect, expectRightAbove, mockRouter, renderWithProviders, setMockParams, shownOpacity } from '@/test/render';

import { BizVenueBookingDetail } from './BizVenueBookingDetail';
import { VenueAddonEditor } from './VenueAddonEditor';
import { VenueOverrideEditor } from './VenueOverrideEditor';
import { VenueSessionEditor } from './VenueSessionEditor';
import { VenueSettings } from './VenueSettings';
import { VenueTermsEditor } from './VenueTermsEditor';
import { separateNumbers } from '@/lib/separator';

// Plan 17: a venue's owner sets it up and runs its bookings; staff see the bookings with the first name only. The demo
// venue registered at 9 am on Sunday 22 November 2026 has the full day (8 am–11 pm) and the evening (7 pm–1 am), an
// Eid price, two add-ons, terms version 1, and bookings: last night (done), tomorrow evening (both sections), Thursday.
const VENUE = { categorySlug: 'venue', serves: 'both' as const, nameAr: 'قاعة التجربة' };
const fill = (s: string, vars: Record<string, string>) => Object.entries(vars).reduce((x, [k, v]) => x.replace(`{{${k}}}`, v), s);
const inBiz = (ui: ReactElement) => <BizGate>{ui}</BizGate>;
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));

async function venueSetup() {
  const { backend, businessId, storage } = await demoOwner(VENUE);
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  const config = await backend.biz.venueConfig(businessId);
  return { backend, businessId, storage, config, render: (ui: ReactElement) => renderWithProviders(inBiz(ui), { backend }) };
}

test('Manage for a venue: the venue settings, the team and settings, but no services, hours or rooms', async () => {
  await renderInBusiness(inBiz(<Manage />), { input: VENUE });
  expect(await screen.findByText(ar.bizVenue.section)).toBeTruthy();
  expect(screen.queryByText(ar.bizEd.services)).toBeNull();
  expect(screen.queryByText(ar.bizHours.title)).toBeNull();
  expect(screen.getByText(ar.bizEd.staff)).toBeTruthy();
  await press(new RegExp(ar.bizVenue.settingsRow));
  expect(mockRouter.push).toHaveBeenCalledWith('/biz/venue');
});

test('venue settings: type and amenities, capacity per section, and the lists that open their editors', async () => {
  const { backend, businessId, config, render } = await venueSetup();
  await render(<VenueSettings />);
  await screen.findByText(ar.bizVenue.title);
  await fireEvent.press(screen.getByRole('radio', { name: ar.venue.type.chalet }));
  await fireEvent.press(screen.getByRole('checkbox', { name: ar.venue.amenity.pool }));
  await press(ar.bizVenue.saveDetails);
  await waitFor(async () => expect(await backend.biz.venueConfig(businessId)).toMatchObject({ venueType: 'chalet', amenities: ['parking', 'pool', 'prayer_room', 'stage'] }));

  const men = fill(ar.bizVenue.capacityOf, { section: ar.venue.section.male });
  await fireEvent.changeText(screen.getByLabelText(men), '٦٠٠٠');
  await fireEvent.press(screen.getAllByRole('button', { name: ar.bizVenue.saveCapacity })[0]);
  expect(await screen.findByText(ar.bizVenue.capacityInvalid)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(men), '٣٥٠');
  await fireEvent.press(screen.getAllByRole('button', { name: ar.bizVenue.saveCapacity })[0]);
  await waitFor(async () => expect((await backend.biz.venueConfig(businessId)).sections[0].capacity).toBe(350));

  // Sessions with their times (the evening ends the next day), the Eid price, the add-ons, the terms.
  expect(screen.getByText('سهرة')).toBeTruthy();
  expect(screen.getByText(ar.venue.nextDay)).toBeTruthy();
  expect(screen.getAllByText(/عيد الأضحى/).length).toBe(2);
  expect(screen.getByText('نظام صوت وإضاءة')).toBeTruthy();
  expect(screen.getByText(fill(ar.bizVenue.termsCurrent, { version: fill(ar.venue.termsVersion, { n: '١' }) }))).toBeTruthy();
  const evening = config.sessions.find((s) => s.nameAr === 'سهرة')!;
  await press(new RegExp('^سهرة'));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/biz/venue-session/[id]', params: { id: evening.id } });
});

test('a new session with its prices per section; a bad time and half a price pair are explained', async () => {
  const { backend, businessId, config, render } = await venueSetup();
  setMockParams({ id: 'new' });
  await render(<VenueSessionEditor />);
  await screen.findByText(ar.bizVenue.sessionNew);
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.nameAr), 'ظهرية');
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.start), '12');
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.end), '١٨:٠٠');
  const menWeekday = fill(ar.bizVenue.priceA11y, { kind: ar.bizVenue.weekday, section: ar.venue.section.male });
  const menWeekend = fill(ar.bizVenue.priceA11y, { kind: ar.bizVenue.weekend, section: ar.venue.section.male });
  await fireEvent.changeText(screen.getByLabelText(menWeekday), '٣٠٠٠');
  await press(ar.bizVenue.save);
  expect(await screen.findByText(ar.bizVenue.badTime)).toBeTruthy();
  expect(screen.getByText(ar.bizVenue.priceBoth)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.start), '12:00');
  await fireEvent.changeText(screen.getByLabelText(menWeekend), '4000');
  await press(ar.bizVenue.save);
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  const saved = (await backend.biz.venueConfig(businessId)).sessions.find((s) => s.nameAr === 'ظهرية')!;
  expect(saved).toMatchObject({ start: '12:00', end: '18:00', active: true, prices: [{ sectionId: config.sections[0].id, weekday: 3000, weekend: 4000 }] });
});

test('editing a session: an end before the start is the next day; it can be turned off; a price pair emptied stops the section', async () => {
  const { backend, businessId, config, render } = await venueSetup();
  const evening = config.sessions.find((s) => s.nameAr === 'سهرة')!;
  setMockParams({ id: evening.id });
  await render(<VenueSessionEditor />);
  await screen.findByText(ar.bizVenue.sessionEdit);
  expect(screen.getByText(ar.venue.nextDay)).toBeTruthy();
  const womenWeekday = fill(ar.bizVenue.priceA11y, { kind: ar.bizVenue.weekday, section: ar.venue.section.female });
  const womenWeekend = fill(ar.bizVenue.priceA11y, { kind: ar.bizVenue.weekend, section: ar.venue.section.female });
  expect(screen.getByLabelText(womenWeekday).props.value).toBe('٦٠٠٠');
  await fireEvent.changeText(screen.getByLabelText(womenWeekday), '');
  await fireEvent.changeText(screen.getByLabelText(womenWeekend), '');
  await fireEvent(screen.getByRole('switch', { name: ar.bizVenue.active }), 'valueChange', false);
  await press(ar.bizVenue.save);
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  const after = (await backend.biz.venueConfig(businessId)).sessions.find((s) => s.id === evening.id)!;
  expect(after.active).toBe(false);
  expect(after.prices.map((p) => p.sectionId)).toEqual([config.sections[0].id]);
});

async function fillDates(day: string, month: string, year: string) {
  for (const [id, field] of [['override-from', ar.bizVenue.from], ['override-to', ar.bizVenue.to]] as const) {
    const box = within(screen.getByTestId(id));
    await fireEvent.changeText(box.getByLabelText(fill(ar.records.part, { field, part: ar.records.day })), day);
    await fireEvent.changeText(box.getByLabelText(fill(ar.records.part, { field, part: ar.records.month })), month);
    await fireEvent.changeText(box.getByLabelText(fill(ar.records.part, { field, part: ar.records.year })), year);
  }
}

test('a dated closure for one session, all sections, with a label', async () => {
  const { backend, businessId, config, render } = await venueSetup();
  setMockParams({ id: 'new' });
  await render(<VenueOverrideEditor />);
  await screen.findByText(ar.bizVenue.overrideNew);
  await fillDates('23', '9', '2027');
  await fireEvent.press(screen.getByRole('radio', { name: 'سهرة' }));
  await fireEvent.press(screen.getByRole('radio', { name: ar.bizVenue.kindClosed }));
  expect(screen.queryByLabelText(ar.bizVenue.price)).toBeNull();
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.label), 'اليوم الوطني');
  await press(ar.bizVenue.save);
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  const evening = config.sessions.find((s) => s.nameAr === 'سهرة')!;
  expect((await backend.biz.venueConfig(businessId)).overrides.find((o) => o.label === 'اليوم الوطني'))
    .toMatchObject({ startsOn: '2027-09-23', endsOn: '2027-09-23', sessionId: evening.id, sectionId: null, closed: true, price: null });
});

test('saving a closure that leaves a visit uncovered shows the notice and stays; a price override goes back (Plan 27)', async () => {
  const { backend, businessId, render } = await venueSetup();
  const visit = (await backend.biz.bookings(businessId, '2026-11-23T00:00:00+03:00', '2026-11-24T00:00:00+03:00')).find((b) => b.siteVisit)!;
  expect(visit.conflict).toBe(false);
  setMockParams({ id: 'new' });
  await render(<VenueOverrideEditor />);
  await screen.findByText(ar.bizVenue.overrideNew);
  await fillDates('23', '11', '2026');
  await fireEvent.press(screen.getByRole('radio', { name: ar.bizVenue.kindClosed }));
  await press(ar.bizVenue.save);
  expect(await screen.findByText(ar.bizEd.affected.one)).toBeTruthy();
  expect(mockRouter.back).not.toHaveBeenCalled();
  await press(ar.bizEd.showAffected);
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/calendar', params: { attention: '1' } });
  // Save is gone (a second press would create a duplicate): «تم» goes back
  expect(screen.queryByRole('button', { name: ar.bizVenue.save })).toBeNull();
  await press(ar.search.done);
  expect(mockRouter.back).toHaveBeenCalled();
});

test('a closure that leaves no visit uncovered goes back (Plan 27)', async () => {
  const { render } = await venueSetup();
  setMockParams({ id: 'new' });
  await render(<VenueOverrideEditor />);
  await screen.findByText(ar.bizVenue.overrideNew);
  await fillDates('23', '9', '2027');
  await fireEvent.press(screen.getByRole('radio', { name: ar.bizVenue.kindClosed }));
  await press(ar.bizVenue.save);
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect(screen.queryByText(ar.bizEd.affected.one)).toBeNull();
});

test('a price override never shows the notice and goes back (Plan 27)', async () => {
  const { render } = await venueSetup();
  setMockParams({ id: 'new' });
  await render(<VenueOverrideEditor />);
  await screen.findByText(ar.bizVenue.overrideNew);
  await fillDates('23', '11', '2026');
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.price), '9000');
  await press(ar.bizVenue.save);
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect(screen.queryByText(ar.bizEd.affected.one)).toBeNull();
});

/** The count after a save reads the bookings ahead: hold it there until released. */
function holdCount(backend: Awaited<ReturnType<typeof venueSetup>>['backend']) {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const read = backend.biz.bookings.bind(backend.biz);
  const bookings = jest.spyOn(backend.biz, 'bookings').mockImplementation(async (...a) => { await gate; return read(...a); });
  return { bookings, release };
}
const countDone = () => waitFor(() => expect(screen.getByRole('button', { name: ar.bizVenue.save }).props.accessibilityState).toMatchObject({ busy: false }));

test('a second press while the count after a save runs does nothing: one save, one way back (Plan 27)', async () => {
  const { backend, businessId, render } = await venueSetup();
  const id = await backend.biz.saveVenueOverride(businessId, { startsOn: '2027-09-23', endsOn: '2027-09-23', sessionId: null, sectionId: null, closed: true, price: null });
  setMockParams({ id });
  await render(<VenueOverrideEditor />);
  await screen.findByText(ar.bizVenue.overrideEdit);
  const { bookings, release } = holdCount(backend);
  const save = jest.spyOn(backend.biz, 'saveVenueOverride');
  await press(ar.bizVenue.save);
  await waitFor(() => expect(bookings).toHaveBeenCalled());
  expect(screen.getByRole('button', { name: ar.bizVenue.save }).props.accessibilityState).toMatchObject({ busy: true, disabled: true });
  await press(ar.bizVenue.save);
  release();
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  await countDone();
  expect(save).toHaveBeenCalledTimes(1);
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

test('Back pressed while the count runs goes back once: the count ending does not pop the screen beneath too (Plan 27)', async () => {
  const { backend, render } = await venueSetup();
  setMockParams({ id: 'new' });
  await render(<VenueOverrideEditor />);
  await screen.findByText(ar.bizVenue.overrideNew);
  const { bookings, release } = holdCount(backend);
  await fillDates('23', '9', '2027');
  await fireEvent.press(screen.getByRole('radio', { name: ar.bizVenue.kindClosed }));
  await press(ar.bizVenue.save);
  await waitFor(() => expect(bookings).toHaveBeenCalled());
  await press(ar.bizCal.back);
  release();
  await countDone();
  await act(async () => {});
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

test('a count that fails after the closure is saved is no save error: the closure stands and the editor goes back (Plan 27)', async () => {
  const { backend, businessId, render } = await venueSetup();
  setMockParams({ id: 'new' });
  await render(<VenueOverrideEditor />);
  await screen.findByText(ar.bizVenue.overrideNew);
  jest.spyOn(backend.biz, 'bookings').mockRejectedValue(new AppError('network'));
  await fillDates('23', '9', '2027');
  await fireEvent.press(screen.getByRole('radio', { name: ar.bizVenue.kindClosed }));
  await press(ar.bizVenue.save);
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect(screen.queryByText(ar.errors.network)).toBeNull();
  expect((await backend.biz.venueConfig(businessId)).overrides.some((o) => o.closed && o.startsOn === '2027-09-23')).toBe(true);
});

test('once the notice shows the form is read-only and looks it, so nothing changed is lost on «تم» (Plan 27, Plan 29)', async () => {
  const { render } = await venueSetup();
  setMockParams({ id: 'new' });
  await render(<VenueOverrideEditor />);
  await screen.findByText(ar.bizVenue.overrideNew);
  const dateParts = () => (['override-from', 'override-to'] as const).flatMap((id) => [ar.records.day, ar.records.month, ar.records.year]
    .map((part) => within(screen.getByTestId(id)).getByLabelText(fill(ar.records.part, { field: id === 'override-from' ? ar.bizVenue.from : ar.bizVenue.to, part }))));
  const radios = () => [ar.bizVenue.allSessions, 'سهرة', ar.bizVenue.allSections, ar.bizVenue.kindPrice, ar.bizVenue.kindClosed]
    .map((name) => screen.getByRole('radio', { name }));
  // Before Save nothing is dimmed.
  for (const el of [screen.getByLabelText(ar.bizVenue.label), ...dateParts(), ...radios()]) expect(shownOpacity(el)).toBe(1);
  await fillDates('23', '11', '2026');
  await fireEvent.press(screen.getByRole('radio', { name: ar.bizVenue.kindClosed }));
  await press(ar.bizVenue.save);
  await screen.findByText(ar.bizEd.affected.one);
  expect(screen.getByLabelText(ar.bizVenue.label).props.editable).toBe(false);
  for (const el of dateParts()) expect(el.props.editable).toBe(false);
  for (const el of radios()) expect(el.props.accessibilityState).toMatchObject({ disabled: true });
  // Locked fields look locked: every field and choice is dimmed, once.
  for (const el of [screen.getByLabelText(ar.bizVenue.label), ...dateParts(), ...radios()]) expect(shownOpacity(el)).toBe(0.5);
});

test('a dated price of the same session and section scope on an overlapping date is refused in plain words', async () => {
  const { backend, businessId, config, render } = await venueSetup();
  const evening = config.sessions.find((s) => s.nameAr === 'سهرة')!;
  await backend.biz.saveVenueOverride(businessId, { startsOn: '2027-09-22', endsOn: '2027-09-24', sessionId: evening.id, sectionId: null, closed: true, price: null });
  setMockParams({ id: 'new' });
  await render(<VenueOverrideEditor />);
  await screen.findByText(ar.bizVenue.overrideNew);
  await fillDates('٢٣', '٩', '٢٠٢٧');
  await fireEvent.press(screen.getByRole('radio', { name: 'سهرة' }));
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.price), '9000');
  await press(ar.bizVenue.save);
  expect(await screen.findByText(ar.errors.overlap)).toBeTruthy();
  expect(mockRouter.back).not.toHaveBeenCalled();
});

test("deleting a dated price asks first", async () => {
  const { backend, businessId, config, render } = await venueSetup();
  const eid = config.overrides.find((o) => !o.closed)!;
  setMockParams({ id: eid.id });
  await render(<VenueOverrideEditor />);
  await screen.findByText(ar.bizVenue.overrideEdit);
  expect(screen.getByLabelText(ar.bizVenue.price).props.value).toBe('١٥٠٠٠');
  await press(ar.bizVenue.delete);
  expect(screen.getByText(ar.bizVenue.deleteBody)).toBeTruthy();
  await press(ar.bizVenue.deleteConfirm);
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect((await backend.biz.venueConfig(businessId)).overrides.some((o) => o.id === eid.id)).toBe(false);
});

test('a new add-on per guest', async () => {
  const { backend, businessId, render } = await venueSetup();
  setMockParams({ id: 'new' });
  await render(<VenueAddonEditor />);
  await screen.findByText(ar.bizVenue.addonNew);
  await press(ar.bizVenue.save);
  expect(await screen.findByText(ar.errors.name_required)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.nameAr), 'عشاء');
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.addonPrice), '٨٥');
  await fireEvent(screen.getByRole('switch', { name: ar.bizVenue.perGuest }), 'valueChange', true);
  await press(ar.bizVenue.save);
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect((await backend.biz.venueConfig(businessId)).addons.find((a) => a.nameAr === 'عشاء')).toMatchObject({ price: 85, perGuest: true, active: true });
});

test('terms: the current version in full, and a new version published after a confirmation', async () => {
  const { backend, businessId, render } = await venueSetup();
  await render(<VenueTermsEditor />);
  await screen.findByText(ar.bizVenue.termsTitle);
  expect(screen.getByText(new RegExp(fill(ar.venue.termsVersion, { n: '١' })))).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.termsBody), 'العربون غير مسترد بعد التأكيد.');
  await press(ar.bizVenue.publish);
  expect(screen.getByText(ar.bizVenue.publishBody)).toBeTruthy();
  await press(ar.bizVenue.publishConfirm);
  expect(await screen.findByText(fill(ar.bizVenue.published, { version: fill(ar.venue.termsVersion, { n: '٢' }) }))).toBeTruthy();
  expect((await backend.biz.venueConfig(businessId)).terms).toMatchObject({ version: 2, body: 'العربون غير مسترد بعد التأكيد.' });
});

test("a venue's calendar lists its bookings by date range, and a booking opens its page", async () => {
  const { backend, businessId, render } = await venueSetup();
  await render(<Calendar />);
  expect(await screen.findByText(ar.bizVenue.bookings)).toBeTruthy();
  const rows = await backend.biz.venueBookings(businessId, '2026-11-15T00:00:00Z', '2026-12-15T00:00:00Z', true);
  const tomorrow = rows.find((b) => b.day === '2026-11-23')!;
  const card = await screen.findByTestId(`venue-booking-${tomorrow.id}`);
  expect(within(card).getByText('سلمان العنزي')).toBeTruthy();
  expect(within(card).getByText(separateNumbers(fill(ar.bizVenue.cardLine, { session: 'سهرة', time: fill(ar.venue.sessionTime, { start: '٧:٠٠ م', end: '١:٠٠ ص' }) }), 'ar'))).toBeTruthy();
  // The cancelled one only on request.
  expect(screen.queryByText('العنود العنزي')).toBeNull();
  await fireEvent(screen.getByRole('switch', { name: ar.bizVenue.showCancelled }), 'valueChange', true);
  expect(await screen.findByText('العنود العنزي')).toBeTruthy();
  await fireEvent.press(screen.getByTestId(`venue-booking-${tomorrow.id}`));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/biz/venue-booking/[id]', params: { id: tomorrow.id, day: '2026-11-23' } });
});

test("the owner's booking page: name, number, notes, price lines, terms; cancel with a confirmation", async () => {
  const { backend, businessId, render } = await venueSetup();
  const rows = await backend.biz.venueBookings(businessId, '2026-11-15T00:00:00Z', '2026-12-15T00:00:00Z', true);
  const tomorrow = rows.find((b) => b.day === '2026-11-23')!;
  setMockParams({ id: tomorrow.id, day: '2026-11-23' });
  await render(<BizVenueBookingDetail />);
  await screen.findByText(ar.bizVenue.detailTitle);
  expect(screen.getByText('سلمان العنزي')).toBeTruthy();
  expect(screen.getByText('+966500000302')).toBeTruthy();
  expect(screen.getByText(/زفاف/)).toBeTruthy();
  expect(screen.getByText('١٢٬٥٠٠ ر.س')).toBeTruthy();
  expect(screen.getByText(new RegExp(fill(ar.venue.termsVersion, { n: '١' })))).toBeTruthy();
  // Not started: no completed / no-show yet.
  expect(screen.queryByRole('button', { name: ar.bizCal.markCompleted })).toBeNull();
  await press(ar.bizCal.cancel);
  expect(screen.getByText(ar.bizVenue.cancelBody)).toBeTruthy();
  await press(ar.bizCal.cancelConfirm);
  await waitFor(async () => expect((await backend.biz.venueBookings(businessId, '2026-11-15T00:00:00Z', '2026-12-15T00:00:00Z', true))
    .find((b) => b.id === tomorrow.id)?.status).toBe('cancelled_by_business'));
});

test('after the start: completed or no-show, then corrected within 7 days', async () => {
  const { backend, businessId, render } = await venueSetup();
  const rows = await backend.biz.venueBookings(businessId, '2026-11-15T00:00:00Z', '2026-12-15T00:00:00Z', true);
  const done = rows.find((b) => b.status === 'completed')!;
  setMockParams({ id: done.id, day: done.day });
  await render(<BizVenueBookingDetail />);
  await screen.findByText(ar.bizVenue.detailTitle);
  expect(screen.queryByRole('button', { name: ar.bizCal.cancel })).toBeNull();
  await press(ar.bizCal.toNoShow);
  await waitFor(async () => expect((await backend.biz.venueBookings(businessId, '2026-11-15T00:00:00Z', '2026-12-15T00:00:00Z', true))
    .find((b) => b.id === done.id)?.status).toBe('no_show'));
  expect(await screen.findByRole('button', { name: ar.bizCal.toCompleted })).toBeTruthy();
});

test('staff see the first name only and cannot cancel, but can mark a started booking completed', async () => {
  const { businessId, storage } = await demoOwner(VENUE);
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  raw.biz.businesses.find((b: { id: string }) => b.id === businessId).ownerId = '00000000-0000-4000-8000-0000000000aa';
  raw.biz.staff.filter((s: { businessId: string }) => s.businessId === businessId)[0].profileId = DEMO_USER;
  await storage.setItem('demo-state', JSON.stringify(raw));
  const evening = '2026-11-23T17:00:00Z'; // tomorrow's evening has begun
  const backend = createDemoBackend({ now: () => new Date(evening), storage });
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  const rows = await backend.biz.venueBookings(businessId, '2026-11-15T00:00:00Z', '2026-12-15T00:00:00Z');
  const tonight = rows.find((b) => b.day === '2026-11-23')!;
  setMockParams({ id: tonight.id, day: '2026-11-23' });
  await renderWithProviders(inBiz(<BizVenueBookingDetail />), { backend, now: () => new Date(evening) });
  await screen.findByText(ar.bizVenue.detailTitle);
  expect(screen.getByText('سلمان')).toBeTruthy();
  expect(screen.queryByText('سلمان العنزي')).toBeNull();
  expect(screen.queryByText('+966500000302')).toBeNull();
  expect(screen.getByText(ar.bizVenue.ownerOnly)).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.bizCal.cancel })).toBeNull();
  await press(ar.bizCal.markCompleted);
  await waitFor(async () => expect((await backend.biz.venueBookings(businessId, '2026-11-15T00:00:00Z', '2026-12-15T00:00:00Z'))
    .find((b) => b.id === tonight.id)?.status).toBe('completed'));
});

test('opened from a notification (no day), a booking outside the day around today is still found', async () => {
  const { backend, businessId, render } = await venueSetup();
  const rows = await backend.biz.venueBookings(businessId, '2026-11-15T00:00:00Z', '2026-12-15T00:00:00Z', true);
  const thursday = rows.find((b) => b.day === '2026-11-26')!; // four days ahead
  setMockParams({ id: thursday.id });
  await render(<BizVenueBookingDetail />);
  expect(await screen.findByText(ar.bizVenue.detailTitle)).toBeTruthy();
  expect(screen.getByText('هيا السبيعي')).toBeTruthy();
});

// ------------------------------------------------------------------ Plan 18
test('a new session whose prices fail to save is saved once: the retry updates it instead of adding another', async () => {
  const { backend, businessId, render } = await venueSetup();
  const before = (await backend.biz.venueConfig(businessId)).sessions.length;
  const saveSession = jest.spyOn(backend.biz, 'saveVenueSession');
  jest.spyOn(backend.biz, 'saveVenuePrices').mockRejectedValueOnce(new AppError('network'));
  setMockParams({ id: 'new' });
  await render(<VenueSessionEditor />);
  await screen.findByText(ar.bizVenue.sessionNew);
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.nameAr), 'ظهرية');
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.start), '12:00');
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.end), '18:00');
  await fireEvent.changeText(screen.getByLabelText(fill(ar.bizVenue.priceA11y, { kind: ar.bizVenue.weekday, section: ar.venue.section.male })), '3000');
  await fireEvent.changeText(screen.getByLabelText(fill(ar.bizVenue.priceA11y, { kind: ar.bizVenue.weekend, section: ar.venue.section.male })), '4000');
  await press(ar.bizVenue.save);
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  expect(mockRouter.back).not.toHaveBeenCalled();
  const first = await saveSession.mock.results[0].value;
  await press(ar.bizVenue.save);
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect(saveSession).toHaveBeenCalledTimes(2);
  expect(saveSession.mock.calls[1][1]).toMatchObject({ id: first, nameAr: 'ظهرية' });
  const after = (await backend.biz.venueConfig(businessId)).sessions;
  expect(after).toHaveLength(before + 1);
  expect(after.find((s) => s.id === first)).toMatchObject({ prices: [{ weekday: 3000, weekend: 4000 }] });
});

test('a booking that has ended is not offered for cancellation; it can still be marked', async () => {
  const { backend, businessId, storage } = await venueSetup();
  const rows = await backend.biz.venueBookings(businessId, '2026-11-15T00:00:00Z', '2026-12-15T00:00:00Z');
  const tomorrow = rows.find((b) => b.day === '2026-11-23')!; // 7 pm to 1 am, over by 22:00 UTC
  const later = '2026-11-23T23:00:00Z';
  const at = createDemoBackend({ now: () => new Date(later), storage });
  setMockParams({ id: tomorrow.id, day: '2026-11-23' });
  await renderWithProviders(inBiz(<BizVenueBookingDetail />), { backend: at, now: () => new Date(later) });
  await screen.findByText(ar.bizVenue.detailTitle);
  expect(screen.queryByRole('button', { name: ar.bizCal.cancel })).toBeNull();
  expect(screen.getByRole('button', { name: ar.bizCal.markCompleted })).toBeTruthy();
  await expect(at.biz.setVenueBookingStatus(tomorrow.id, 'cancelled_by_business')).rejects.toMatchObject({ code: 'too_late' });
});

test('a cancellation the server finds too late (the booking ended meanwhile) says so in words for a cancellation', async () => {
  const { backend, businessId, render } = await venueSetup();
  const rows = await backend.biz.venueBookings(businessId, '2026-11-15T00:00:00Z', '2026-12-15T00:00:00Z');
  const tomorrow = rows.find((b) => b.day === '2026-11-23')!;
  jest.spyOn(backend.biz, 'setVenueBookingStatus').mockRejectedValueOnce(new AppError('too_late'));
  setMockParams({ id: tomorrow.id, day: '2026-11-23' });
  await render(<BizVenueBookingDetail />);
  await screen.findByText(ar.bizVenue.detailTitle);
  await press(ar.bizCal.cancel);
  await press(ar.bizCal.cancelConfirm);
  expect(await screen.findByText(ar.bizCal.cancelTooLate)).toBeTruthy();
  expect(screen.queryByText(ar.bizCal.correctionTooLate)).toBeNull();
});

test("a venue's calendar does not wait on the business settings: it shows while they fail", async () => {
  const { backend, render } = await venueSetup();
  jest.spyOn(backend.biz, 'getSettings').mockRejectedValue(new AppError('network'));
  await render(<Calendar />);
  expect(await screen.findByText(ar.bizVenue.bookings)).toBeTruthy();
});

test("the owner's page for a booking made without terms says so from the owner's side", async () => {
  const { backend, businessId, render } = await venueSetup();
  const rows = await backend.biz.venueBookings(businessId, '2026-11-15T00:00:00Z', '2026-12-15T00:00:00Z');
  const tomorrow = rows.find((b) => b.day === '2026-11-23')!;
  jest.spyOn(backend.biz, 'venueBookings').mockResolvedValue(rows.map((b) => ({ ...b, termsVersion: null, termsAcceptedAt: null })));
  setMockParams({ id: tomorrow.id, day: '2026-11-23' });
  await render(<BizVenueBookingDetail />);
  expect(await screen.findByText(ar.bizVenue.noTermsAccepted)).toBeTruthy();
});

test("session and add-on names and a dated price's label are not autocorrected", async () => {
  const { render } = await venueSetup();
  setMockParams({ id: 'new' });
  const session = await render(<VenueSessionEditor />);
  await screen.findByText(ar.bizVenue.sessionNew);
  expectNoAutocorrect(screen.getByLabelText(ar.bizVenue.nameAr));
  expectNoAutocorrect(screen.getByLabelText(ar.bizVenue.nameEn));
  await session.unmount();
  const addon = await render(<VenueAddonEditor />);
  await screen.findByText(ar.bizVenue.addonNew);
  expectNoAutocorrect(screen.getByLabelText(ar.bizVenue.nameAr));
  expectNoAutocorrect(screen.getByLabelText(ar.bizVenue.nameEn));
  await addon.unmount();
  await render(<VenueOverrideEditor />);
  await screen.findByText(ar.bizVenue.overrideNew);
  expectNoAutocorrect(screen.getByLabelText(ar.bizVenue.label));
});

test("in the venue editors a field's error goes as soon as that field is changed, not at the next save", async () => {
  const { render } = await venueSetup();
  setMockParams({ id: 'new' });
  const session = await render(<VenueSessionEditor />);
  await screen.findByText(ar.bizVenue.sessionNew);
  const menWeekday = fill(ar.bizVenue.priceA11y, { kind: ar.bizVenue.weekday, section: ar.venue.section.male });
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.start), '12');
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.end), '13');
  await fireEvent.changeText(screen.getByLabelText(menWeekday), '٣٠٠٠');
  await press(ar.bizVenue.save);
  expect(await screen.findAllByText(ar.bizVenue.badTime)).toHaveLength(2);
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.start), '12:00');
  expect(screen.getAllByText(ar.bizVenue.badTime)).toHaveLength(1); // the end's stays
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.end), '13:00');
  expect(screen.queryByText(ar.bizVenue.badTime)).toBeNull();
  expect(screen.getByText(ar.bizVenue.priceBoth)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(menWeekday), '');
  expect(screen.queryByText(ar.bizVenue.priceBoth)).toBeNull();
  await session.unmount();

  const addon = await render(<VenueAddonEditor />);
  await screen.findByText(ar.bizVenue.addonNew);
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.nameAr), 'عشاء');
  await press(ar.bizVenue.save);
  expect(await screen.findByText(ar.bizVenue.badAddonPrice)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.addonPrice), '٨٥');
  expect(screen.queryByText(ar.bizVenue.badAddonPrice)).toBeNull();
  await addon.unmount();

  await render(<VenueOverrideEditor />);
  await screen.findByText(ar.bizVenue.overrideNew);
  await press(ar.bizVenue.save);
  expect(await screen.findByText(ar.bizVenue.badDates)).toBeTruthy();
  expect(screen.getByText(ar.bizVenue.badPrice)).toBeTruthy();
  await fireEvent.changeText(within(screen.getByTestId('override-from')).getByLabelText(fill(ar.records.part, { field: ar.bizVenue.from, part: ar.records.day })), '1');
  expect(screen.queryByText(ar.bizVenue.badDates)).toBeNull();
  expect(screen.getByText(ar.bizVenue.badPrice)).toBeTruthy(); // another field's error stays
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.price), '٩٠٠٠');
  expect(screen.queryByText(ar.bizVenue.badPrice)).toBeNull();
});

test('a refused session or dated price says right above the save button to check the fields above, until they are fixed', async () => {
  const { render } = await venueSetup();
  setMockParams({ id: 'new' });
  const session = await render(<VenueSessionEditor />);
  await screen.findByText(ar.bizVenue.sessionNew);
  await press(ar.bizVenue.save);
  expectRightAbove(await screen.findByText(ar.common.checkAbove), ar.bizVenue.save);
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.start), '12:00');
  expect(screen.getByText(ar.common.checkAbove)).toBeTruthy(); // the end is still wrong
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.end), '18:00');
  expect(screen.queryByText(ar.common.checkAbove)).toBeNull();
  await session.unmount();

  await render(<VenueOverrideEditor />);
  await screen.findByText(ar.bizVenue.overrideNew);
  await press(ar.bizVenue.save);
  expectRightAbove(await screen.findByText(ar.common.checkAbove), ar.bizVenue.save);
  await fillDates('23', '9', '2027');
  await fireEvent.changeText(screen.getByLabelText(ar.bizVenue.price), '٩٠٠٠');
  expect(screen.queryByText(ar.common.checkAbove)).toBeNull();
});
