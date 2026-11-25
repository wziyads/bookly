import { calendarPeriods, hijriParts } from '@app/core';

import { addDays, riyadhDay } from '@/lib/dates';

import type { Gender, VenuePriceLine } from '../types';
import { venueLines, venueTimes, type HeldVenueBooking, type VenueModel, type VenueOverride } from '../venue';
import { BUSINESSES, ids } from './seed';

export const VENUE_TERMS_TEXT = [
  'يُدفع المبلغ كاملًا لدى القاعة قبل موعد المناسبة.',
  'الإلغاء مجاني حتى ٤٨ ساعة قبل بداية الجلسة.',
  'يُمنع التدخين داخل القاعة، ويُرجى الالتزام بعدد الضيوف المحجوز.',
  'القاعة غير مسؤولة عن المقتنيات الشخصية.',
].join('\n');

/** The day the next Eid al-Adha starts (10 Dhu al-Hijjah) and its last day, after today; a fixed one if the engine has no Hijri calendar. */
export function nextEidAdha(today: string): { startsOn: string; endsOn: string } {
  try {
    const year = hijriParts(today).year;
    for (const y of [year, year + 1]) {
      const eid = calendarPeriods(y).find((p) => p.kind === 'eid_adha');
      if (eid && eid.startsOn > today) return { startsOn: eid.startsOn, endsOn: eid.endsOn };
    }
  } catch { /* no Hijri calendar on this engine */ }
  return { startsOn: '2027-05-16', endsOn: '2027-05-19' };
}

const LABEL_EID = 'عيد الأضحى';

/** The sessions, prices, add-ons and terms every demo venue starts with, for its sections (capacity 300 men, 400 women). */
function config(sections: { id: string; gender: Gender }[], today: string, newId: (kind: string) => string, fixed = false): Omit<VenueModel, 'businessId' | 'approved' | 'maxDaysAhead' | 'cancelFreeHours' | 'venueType' | 'amenities'> {
  const id = (fixedId: string, kind: string) => (fixed ? fixedId : newId(kind));
  const evening = id(ids.venueEvening, 'v');
  const fullDay = id(ids.venueFullDay, 'v');
  const price = (men: [number, number], women: [number, number]) => sections.map((s) => {
    const [weekday, weekend] = s.gender === 'male' ? men : women;
    return { sectionId: s.id, weekday, weekend };
  });
  const eid = nextEidAdha(today);
  const overrides: VenueOverride[] = [
    // Eid: the evening at one price for every section, and the full day closed on Eid day.
    { id: id(ids.venueEid, 'o'), startsOn: eid.startsOn, endsOn: eid.endsOn, sessionId: evening, sectionId: null, closed: false, price: 15000, label: LABEL_EID },
    { id: id(ids.venueEidClosed, 'o'), startsOn: eid.startsOn, endsOn: eid.startsOn, sessionId: fullDay, sectionId: null, closed: true, price: null, label: LABEL_EID },
  ];
  return {
    sections: sections.map((s) => ({ ...s, capacity: s.gender === 'male' ? 300 : 400 })),
    sessions: [
      // 7 pm to 1 am: it ends the next day.
      { id: evening, nameAr: 'سهرة', nameEn: 'Evening', start: '19:00', end: '01:00', active: true, prices: price([5000, 7000], [6000, 8500]) },
      { id: fullDay, nameAr: 'يوم كامل', nameEn: 'Full day', start: '08:00', end: '23:00', active: true, prices: price([9000, 12000], [10000, 14000]) },
    ],
    overrides,
    addons: [
      { id: id(ids.venueSound, 'u'), nameAr: 'نظام صوت وإضاءة', nameEn: 'Sound and lighting', price: 1500, perGuest: false, active: true },
      { id: id(ids.venueCatering, 'u'), nameAr: 'ضيافة قهوة وتمر', nameEn: 'Coffee and dates', price: 25, perGuest: true, active: true },
    ],
    terms: [{ id: id(ids.venueTerms, 'w'), version: 1, body: VENUE_TERMS_TEXT, createdAt: '2026-11-01T09:00:00.000Z' }],
  };
}

/** The customer side's demo venue «قاعة الريان للاحتفالات», with the next Eid al-Adha priced. */
export function demoVenueModel(now: Date): VenueModel {
  const b = BUSINESSES.find((x) => x.id === ids.venue)!;
  return {
    businessId: b.id, approved: true, maxDaysAhead: b.maxDaysAhead, cancelFreeHours: b.cancelFreeHours,
    venueType: b.venueType ?? null, amenities: b.amenities ?? [],
    ...config([{ id: ids.venueMen, gender: 'male' }, { id: ids.venueWomen, gender: 'female' }], riyadhDay(now), () => '', true),
  };
}

/** The next date on `weekday` (0 = Sunday) after tomorrow, so it can still be booked. */
export const nextOn = (today: string, weekday: number): string => {
  let d = addDays(today, 2);
  while (new Date(`${d}T12:00:00Z`).getUTCDay() !== weekday) d = addDays(d, 1);
  return d;
};

/** Someone else's booking at the demo venue: the women's section on the coming Thursday evening. */
export function othersVenueBookings(now: Date): HeldVenueBooking[] {
  const day = nextOn(riyadhDay(now), 4);
  return [{ businessId: ids.venue, userId: null, sectionIds: [ids.venueWomen], ...venueTimes(day, '19:00', '01:00'), status: 'confirmed' }];
}

/**
 * A business-side venue booking as demo keeps it. The session's names as booked (0042) are optional: a demo saved before
 * them falls back to the session's current names.
 */
export interface StoredBizVenueBooking extends HeldVenueBooking {
  id: string; sessionId: string; day: string; guests: number; personName: string; personPhone: string | null; notes: string;
  priceLines: VenuePriceLine[]; total: number; termsId: string | null; termsAcceptedAt: string | null; lateCancel: boolean;
  cancelledAt: string | null; createdAt: string; sessionNameAr?: string; sessionNameEn?: string;
}

/** A venue registered in demo business mode: the same sessions, prices, add-ons and terms, and four bookings around now. */
export function venueSample(businessId: string, sections: { id: string; gender: Gender }[], now: Date, newId: (kind: string) => string, cancelFreeHours: number) {
  const today = riyadhDay(now);
  const model: VenueModel = {
    businessId, approved: true, maxDaysAhead: 365, cancelFreeHours, venueType: 'hall', amenities: ['parking', 'prayer_room', 'stage'],
    ...config(sections, today, newId),
  };
  const [evening, fullDay] = model.sessions;
  const first = model.sections[0];
  const last = model.sections[model.sections.length - 1];
  const terms = model.terms[0];
  const make = (sessionId: string, day: string, sectionIds: string[], status: StoredBizVenueBooking['status'], guests: number,
    personName: string, personPhone: string, notes = '', addons: string[] = []): StoredBizVenueBooking => {
    const s = model.sessions.find((x) => x.id === sessionId)!;
    const { lines, total } = venueLines(model, sessionId, sectionIds, day, guests, addons);
    return {
      id: newId('k'), businessId, userId: null, sessionId, sessionNameAr: s.nameAr, sessionNameEn: s.nameEn, day, sectionIds,
      ...venueTimes(day, s.start, s.end), status, guests, personName,
      personPhone, notes, priceLines: lines, total, termsId: terms.id, termsAcceptedAt: new Date(now.getTime() - 5 * 86_400_000).toISOString(),
      lateCancel: false, cancelledAt: status === 'cancelled_by_customer' ? new Date(now.getTime() - 86_400_000).toISOString() : null,
      createdAt: new Date(now.getTime() - 6 * 86_400_000).toISOString(),
    };
  };
  const bookings = [
    // Yesterday evening (over at 1 am today), held and done, by the site visitor who comes again tomorrow (siteVisitSample).
    make(evening.id, addDays(today, -1), [first.id], 'completed', 180, 'خالد الشمري', '+966500000312'),
    // Tomorrow evening, both sections, with the sound system.
    make(evening.id, addDays(today, 1), model.sections.map((s) => s.id), 'confirmed', 450, 'سلمان العنزي', '+966500000302', 'زفاف، الدخول من البوابة الشمالية',
      [model.addons[0].id]),
    // A full day on the coming Thursday, with coffee for every guest.
    make(fullDay.id, nextOn(today, 4), [last.id], 'confirmed', 120, 'هيا السبيعي', '+966500000303', '', [model.addons[1].id]),
    make(evening.id, addDays(today, 3), [first.id], 'cancelled_by_customer', 90, 'العنود العنزي', '+966500000304'),
  ];
  return { model, bookings };
}
