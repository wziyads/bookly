import { addDays, riyadhDay } from '@/lib/dates';

import type { BizService, BizStaff, ShiftRow } from '../bizTypes';
import { BARBER_PRESETS } from '../presets';
import type { Gender } from '../types';
import type { StoredBizBooking } from './biz';

const MIN = 60_000;
const WINDOWS = [['09:00', '13:00'], ['16:00', '23:00']] as const;

type Section = { id: string; gender: Gender };
type NewId = (kind: string) => string;

const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+03:00`);
const floorTo = (ms: number, minutes: number) => Math.floor(ms / (minutes * MIN)) * minutes * MIN;

const NAMES: Record<Gender, { staff: [string, string][]; clients: [string, string, string] }> = {
  male: { staff: [['خالد العتيبي', 'حلاق أول'], ['سعد القحطاني', 'حلاق']], clients: ['فهد السبيعي', 'سلمان العنزي', 'زائر'] },
  female: { staff: [['نورة الدوسري', 'أخصائية'], ['ريم الشمري', 'أخصائية']], clients: ['هيا السبيعي', 'العنود العنزي', 'زائرة'] },
};

function servicesFor(category: string, section: Section): Omit<BizService, 'id' | 'staffIds'>[] {
  const base = { sectionId: section.id, bufferMin: 0, needsRoom: false, active: true, homeVisit: false };
  if (category === 'barber') {
    return BARBER_PRESETS.map((p) => ({ ...base, ...p, sameGenderStaff: false, throughPrayer: false }));
  }
  const men = section.gender === 'male';
  if (category === 'spa') {
    return [{ ...base, nameAr: men ? 'مساج استرخاء للرجال' : 'مساج استرخاء للنساء', nameEn: men ? 'Relaxation massage (men)' : 'Relaxation massage (women)',
      durationMin: 60, price: 200, sameGenderStaff: true, throughPrayer: false }];
  }
  return [{ ...base, nameAr: 'مكياج سهرة', nameEn: 'Evening makeup', durationMin: 90, price: 400, sameGenderStaff: false, throughPrayer: false }];
}

/** Sample services, staff, hours and four bookings around `now`, so business mode can be tried in demo. */
export function buildSample(category: string, businessId: string, sections: Section[], now: Date, newId: NewId) {
  const services: (BizService & { businessId: string })[] = [];
  const staff: (BizStaff & { businessId: string; profileId: string | null; declined: boolean })[] = [];
  for (const section of sections) {
    const people = category === 'barber' ? NAMES[section.gender].staff : NAMES[section.gender].staff.slice(0, 1);
    const sectionStaff = people.map(([name, title]) => ({
      id: newId('e'), businessId, sectionId: section.id, name, title, phone: null, gender: section.gender, showPhoto: false,
      photoPath: null, active: true, linked: false, serviceIds: [] as string[], profileId: null, declined: false,
    }));
    for (const s of servicesFor(category, section)) {
      const id = newId('d');
      services.push({ ...s, id, businessId, staffIds: sectionStaff.map((m) => m.id) });
      sectionStaff.forEach((m) => m.serviceIds.push(id));
    }
    staff.push(...sectionStaff);
  }
  const shifts: ShiftRow[] = staff.flatMap((m) => [0, 1, 2, 3, 4, 5, 6].flatMap((weekday) =>
    WINDOWS.map(([start, end]) => ({ staffId: m.id, schedule: 'regular' as const, weekday, start, end }))));

  // Four bookings in the first section: one done earlier, one walk-in under way, two coming up inside the hours.
  const section = sections[0];
  const service = services.find((s) => s.sectionId === section.id)!;
  const [a, b = a] = staff.filter((m) => m.sectionId === section.id);
  const dur = service.durationMin * MIN;
  const [regular, other, walkInName] = NAMES[section.gender].clients;
  const make = (startMs: number, who: typeof a, status: StoredBizBooking['status'], source: StoredBizBooking['source'],
    personName: string, personPhone: string | null): StoredBizBooking => ({
    id: newId('f'), businessId, serviceId: service.id, staffId: who.id, roomId: null,
    start: new Date(startMs).toISOString(), end: new Date(startMs + dur).toISOString(), busyUntil: new Date(startMs + dur).toISOString(),
    status, source, personName, personPhone, personGender: section.gender, notes: '', price: service.price, lateCancel: false,
  });

  const t = now.getTime();
  const done = make(floorTo(t - 120 * MIN, 30), a, 'completed', 'app', regular, '+966500000201');
  const walkIn = make(floorTo(t - 30 * MIN, 15), b, 'confirmed', 'walk_in', walkInName, null);
  const after = Math.max(t + 30 * MIN, Date.parse(walkIn.busyUntil));
  const upcoming: number[] = [];
  const today = riyadhDay(now);
  for (const day of [today, addDays(today, 1)]) {
    for (const [ws, we] of WINDOWS) {
      for (let s = at(day, ws); s + dur <= at(day, we) && upcoming.length < 2; s += 30 * MIN) {
        if (s >= after && (upcoming.length === 0 || s >= upcoming[0] + dur)) upcoming.push(s);
      }
    }
  }
  const bookings = [
    done, walkIn,
    make(upcoming[0], a, 'confirmed', 'app', regular, '+966500000201'),
    make(upcoming[1], b, 'confirmed', 'app', other, '+966500000202'),
  ];
  return { services, staff, shifts, bookings };
}
