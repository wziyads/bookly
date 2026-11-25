import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { BizGate } from '@/features/biz/BizGate';
import { BizBookingDetail } from '@/features/biz/calendar/BizBookingDetail';
import { Calendar } from '@/features/biz/calendar/Calendar';
import { ar } from '@/i18n/ar';
import { DEMO_USER, demoOwner } from '@/test/biz';
import { mockRouter, renderWithProviders, setMockParams } from '@/test/render';

import { SiteVisitSettings } from './SiteVisitSettings';
import { dayStart } from './VenueCalendar';
import { VenueSettings } from './VenueSettings';
import { separateNumbers } from '@/lib/separator';

// Plan 19: the venue's owner switches site visits on in the venue settings (length, who receives visitors, their hours
// through the hours editor); visits show in the venue's Calendar tab next to its bookings and open the ordinary booking
// page. The demo venue registered on Sunday 22 November 2026 at 9 am takes visits (30 minutes, its men's supervisor,
// Saturday–Thursday 16:00–22:00) and has one visit tomorrow at 4 pm and one yesterday.
const VENUE = { categorySlug: 'venue', serves: 'both' as const, nameAr: 'قاعة التجربة' };
const fill = (s: string, vars: Record<string, string>) => Object.entries(vars).reduce((x, [k, v]) => x.replace(`{{${k}}}`, v), s);
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const minutes = (n: string) => fill(ar.bizVisit.minutes, { n });
const MEN = 'سعد القحطاني';
const WOMEN = 'نورة الدوسري';
const chip = (name: string, female = false) => fill(ar.bizVisit.staffIn, { name, section: female ? ar.venue.section.female : ar.venue.section.male });

async function venueSetup() {
  const { backend, businessId } = await demoOwner(VENUE);
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  const staff = await backend.biz.listStaff(businessId);
  return {
    backend, businessId, men: staff.find((m) => m.gender === 'male')!, women: staff.find((m) => m.gender === 'female')!,
    render: (ui: ReactElement) => renderWithProviders(<BizGate>{ui}</BizGate>, { backend }),
  };
}

test('venue settings show site visits, on for 30 minutes with the supervisor, and open their settings', async () => {
  const { render } = await venueSetup();
  await render(<VenueSettings />);
  expect(await screen.findByText(ar.bizVisit.title)).toBeTruthy();
  const row = separateNumbers(fill(ar.bizVisit.rowOn, { minutes: minutes('٣٠') }), 'ar');
  expect(await screen.findByText(row)).toBeTruthy();
  expect(screen.getByText(MEN)).toBeTruthy();
  await press(new RegExp(row));
  expect(mockRouter.push).toHaveBeenCalledWith('/biz/site-visits');
});

test('on a database without site visits the venue settings leave them out', async () => {
  const { backend, render } = await venueSetup();
  jest.spyOn(backend.biz, 'siteVisits').mockResolvedValue({ supported: false, on: false, minutes: 30, staffIds: [] });
  await render(<VenueSettings />);
  await screen.findByText(ar.bizVenue.title);
  await screen.findByText(ar.bizVenue.sessions);
  expect(screen.queryByText(ar.bizVisit.title)).toBeNull();
});

test('site visit settings: the length and who receives visitors are saved; their hours open the hours editor', async () => {
  const { backend, businessId, men, women, render } = await venueSetup();
  await render(<SiteVisitSettings />);
  const sw = await screen.findByRole('switch', { name: ar.bizVisit.on });
  expect(sw.props.accessibilityState).toMatchObject({ checked: true });
  expect(screen.getByRole('radio', { name: minutes('٣٠') }).props.accessibilityState).toMatchObject({ selected: true });
  expect(screen.getByRole('checkbox', { name: chip(MEN) }).props.accessibilityState).toMatchObject({ checked: true });
  expect(screen.getByRole('checkbox', { name: chip(WOMEN, true) }).props.accessibilityState).toMatchObject({ checked: false });

  await fireEvent.press(screen.getByRole('radio', { name: minutes('٤٥') }));
  await fireEvent.press(screen.getByRole('checkbox', { name: chip(WOMEN, true) }));
  await press(ar.bizVisit.save);
  expect(await screen.findByText(ar.bizVisit.saved)).toBeTruthy();
  expect(await backend.biz.siteVisits(businessId)).toEqual({ supported: true, on: true, minutes: 45, staffIds: [men.id, women.id].sort() });

  // the hours of those who receive visitors, in the ordinary hours editor (her row appears once the saved settings reload)
  await fireEvent.press(await screen.findByRole('button', { name: fill(ar.bizVisit.hoursOf, { name: WOMEN }) }));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/biz/hours/[staffId]', params: { staffId: women.id } });

  // nobody chosen: the database's refusal, in words
  await fireEvent.press(screen.getByRole('checkbox', { name: chip(MEN) }));
  await fireEvent.press(screen.getByRole('checkbox', { name: chip(WOMEN, true) }));
  await press(ar.bizVisit.save);
  expect(await screen.findByText(ar.errors.staff_required)).toBeTruthy();

  // off: the visits booked stay
  await fireEvent(screen.getByRole('switch', { name: ar.bizVisit.on }), 'valueChange', false);
  expect(screen.getByText(ar.bizVisit.offNote)).toBeTruthy();
  await press(ar.bizVisit.save);
  await waitFor(async () => expect((await backend.biz.siteVisits(businessId)).on).toBe(false));
});

test("the venue's Calendar tab lists visits by time among its bookings; a visit opens the ordinary booking page", async () => {
  const { render } = await venueSetup();
  await render(<Calendar />);
  const cards = async () => (await screen.findAllByTestId(/^(visit|venue)-booking-/)).map((c) => String(c.props.testID).split('-')[0]);
  await screen.findByText(ar.visit.title);
  // last night's booking (over at 1 am today), then tomorrow: the visit at 4 pm and the evening booking at 7 pm
  expect((await cards()).slice(0, 3)).toEqual(['venue', 'visit', 'venue']);
  const [visit] = await screen.findAllByTestId(/^visit-booking-/);
  expect(screen.getByText(fill(ar.booking.timeRange, { start: '٤:٠٠ م', end: '٤:٣٠ م' }))).toBeTruthy();
  await fireEvent.press(visit);
  const id = String(visit.props.testID).replace('visit-booking-', '');
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/biz/booking/[id]', params: { id, day: '2026-11-23' } });
});

test("a visit's booking page is the ordinary one, free", async () => {
  const { backend, businessId, render } = await venueSetup();
  const day = ['2026-11-23T00:00:00+03:00', '2026-11-24T00:00:00+03:00'].map((d) => new Date(d).toISOString());
  const visit = (await backend.biz.bookings(businessId, day[0], day[1])).find((k) => k.siteVisit)!;
  setMockParams({ id: visit.id, day: '2026-11-23' });
  await render(<BizBookingDetail />);
  expect(await screen.findByText(ar.visit.free)).toBeTruthy();
  expect(screen.getByText(ar.visit.title)).toBeTruthy();
});

test('the visit-hours hint mentions prayer only while the venue closes for prayer (Plan 23)', async () => {
  const { backend, businessId, render } = await venueSetup();
  await backend.biz.updateSettings(businessId, { closesForPrayer: true });
  const first = await render(<SiteVisitSettings />);
  expect(await screen.findByText(ar.bizVisit.hoursHint)).toBeTruthy();
  expect(screen.queryByText(ar.bizVisit.hoursHintNoPrayer)).toBeNull();
  first.unmount();

  await backend.biz.updateSettings(businessId, { closesForPrayer: false });
  await render(<SiteVisitSettings />);
  expect(await screen.findByText(ar.bizVisit.hoursHintNoPrayer)).toBeTruthy();
  expect(screen.queryByText(ar.bizVisit.hoursHint)).toBeNull();
});

// Plan 27: a visit overlapped by a venue event or closure shows «تحتاج متابعة»; ?attention=1 lists only those.
const closeTomorrow = async (backend: Awaited<ReturnType<typeof venueSetup>>['backend'], businessId: string) =>
  backend.biz.saveVenueOverride(businessId, { startsOn: '2026-11-23', endsOn: '2026-11-23', sessionId: null, sectionId: null, closed: true, price: null });

test('a flagged visit shows the attention flag; an unflagged one does not (Plan 27)', async () => {
  const { backend, businessId, render } = await venueSetup();
  const { queryClient } = await render(<Calendar />);
  const visit = await screen.findByTestId(/^visit-booking-/);
  expect(within(visit).queryByText(ar.bizCal.attention)).toBeNull();
  // the same visit once a closure overlaps it
  await closeTomorrow(backend, businessId);
  await act(() => queryClient.invalidateQueries());
  await waitFor(() => expect(within(screen.getByTestId(/^visit-booking-/)).getByText(ar.bizCal.attention)).toBeTruthy());
});

test('with a closure over tomorrow the visit card is flagged (Plan 27)', async () => {
  const { backend, businessId, render } = await venueSetup();
  await closeTomorrow(backend, businessId);
  await render(<Calendar />);
  const visit = await screen.findByTestId(/^visit-booking-/);
  expect(within(visit).getByText(ar.bizCal.attention)).toBeTruthy();
  expect(within(screen.getAllByTestId(/^venue-booking-/)[0]).queryByText(ar.bizCal.attention)).toBeNull();
});

test('?attention=1 lists only flagged upcoming visits, and the chip turns it off (Plan 27)', async () => {
  const { backend, businessId, render } = await venueSetup();
  await closeTomorrow(backend, businessId);
  setMockParams({ attention: '1' });
  await render(<Calendar />);
  expect((await screen.findAllByTestId(/^visit-booking-/)).length).toBe(1);
  expect(screen.queryAllByTestId(/^venue-booking-/)).toEqual([]);
  await press(ar.bizCal.attention);
  await waitFor(() => expect(screen.queryAllByTestId(/^venue-booking-/).length).toBeGreaterThan(0));
});

test('?attention=1 with nothing flagged says so (Plan 27)', async () => {
  const { render } = await venueSetup();
  setMockParams({ attention: '1' });
  await render(<Calendar />);
  expect(await screen.findByText(ar.bizCal.attentionEmpty)).toBeTruthy();
});

test('with the attention filter on, the hint names venue bookings and closures, and the 30-day page is put away (Plan 27)', async () => {
  const { backend, businessId, render } = await venueSetup();
  const venueBookings = jest.spyOn(backend.biz, 'venueBookings');
  const bookings = jest.spyOn(backend.biz, 'bookings');
  const page = [businessId, dayStart('2026-11-22'), dayStart('2026-12-22'), expect.anything()] as const;
  const range = new RegExp(`^${ar.bizVenue.range.replace('{{from}}', '.+').replace('{{to}}', '.+')}$`);
  setMockParams({ attention: '1' });
  await render(<Calendar />);
  expect(await screen.findByText(ar.bizCal.attentionEmpty)).toBeTruthy();
  expect(screen.getByText(ar.bizVenue.attentionHint)).toBeTruthy();
  expect(screen.queryByText(ar.bizCal.attentionHint)).toBeNull();
  expect(screen.queryByRole('header', { name: range })).toBeNull();
  expect(screen.queryByRole('button', { name: ar.bizVenue.prev })).toBeNull();
  expect(screen.queryByRole('button', { name: ar.bizVenue.next })).toBeNull();
  expect(screen.queryByRole('switch', { name: ar.bizVenue.showCancelled })).toBeNull();
  expect(venueBookings).not.toHaveBeenCalled();
  expect(bookings).not.toHaveBeenCalledWith(...page);
  // off again: the 30 days, their controls and their bookings are back
  await press(ar.bizCal.attention);
  expect(await screen.findByRole('button', { name: ar.bizVenue.prev })).toBeTruthy();
  expect(screen.getByRole('button', { name: ar.bizVenue.next })).toBeTruthy();
  expect(screen.getByRole('header', { name: range })).toBeTruthy();
  expect(screen.getByRole('switch', { name: ar.bizVenue.showCancelled })).toBeTruthy();
  expect(screen.queryByText(ar.bizVenue.attentionHint)).toBeNull();
  await waitFor(() => expect(venueBookings).toHaveBeenCalled());
  expect(bookings).toHaveBeenCalledWith(...page);
});
