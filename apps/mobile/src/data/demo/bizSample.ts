import { addDays, riyadhDay } from '@/lib/dates';

import type { BizPet, BizService, BizStaff, ShiftRow } from '../bizTypes';
import { BARBER_PRESETS } from '../presets';
import { PET_CLINIC, type Gender } from '../types';
import type { StoredBizBooking } from './biz';
import { seedClinicRecords } from './petRecords';

const MIN = 60_000;
const WINDOWS = [['09:00', '13:00'], ['16:00', '23:00']] as const;

type Section = { id: string; gender: Gender };
type NewId = (kind: string) => string;

const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+03:00`);
const floorTo = (ms: number, minutes: number) => Math.floor(ms / (minutes * MIN)) * minutes * MIN;

const NAMES: Record<Gender, { staff: [string, string, string][]; clients: [string, string, string] }> = {
  male: { staff: [['خالد العتيبي', 'حلاق أول', 'Senior barber'], ['سعد القحطاني', 'حلاق', 'Barber']], clients: ['فهد السبيعي', 'سلمان العنزي', 'زائر'] },
  female: { staff: [['نورة الدوسري', 'أخصائية', 'Specialist'], ['ريم الشمري', 'أخصائية', 'Specialist']], clients: ['هيا السبيعي', 'العنود العنزي', 'زائرة'] },
};

/** A pet clinic's sample team and the pets of its two sample clients (the bookings carry the owner's number). */
const PET_STAFF: [string, string, string][] = [['د. فهد السبيعي', 'طبيب بيطري', 'Veterinarian'], ['سلمان الرشيدي', 'مختص تجميل حيوانات', 'Pet groomer']];
const PET_CLIENTS: { owner: string; phone: string; name: string; pet: BizPet }[] = [
  { owner: 'عبدالله المطيري', phone: '+966500000201', name: 'لولو', pet: { species: 'cat', breed: 'شيرازي', size: 'small', sex: 'female', birthDate: '2023-03-10' } },
  { owner: 'منيرة الحربي', phone: '+966500000202', name: 'رعد', pet: { species: 'dog', breed: 'جيرمن شيبرد', size: 'large', sex: 'male', birthDate: '2021-06-01' } },
];

function servicesFor(category: string, section: Section): Omit<BizService, 'id' | 'staffIds'>[] {
  const base = { sectionId: section.id, bufferMin: 0, needsRoom: false, active: true, homeVisit: false, sizePrices: null };
  if (category === 'barber') {
    return BARBER_PRESETS.map((p) => ({ ...base, ...p, sameGenderStaff: false, throughPrayer: false }));
  }
  if (category === PET_CLINIC) {
    return [
      { ...base, nameAr: 'كشف عام', nameEn: 'General check-up', durationMin: 30, price: 120, sameGenderStaff: false, throughPrayer: false },
      { ...base, nameAr: 'تجميل واستحمام', nameEn: 'Grooming and bath', durationMin: 60, price: 80, sameGenderStaff: false, throughPrayer: false,
        sizePrices: { small: 80, medium: 120, large: 180 } },
    ];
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
  const petClinic = category === PET_CLINIC;
  // A pet clinic keeps its team and services in one section (the booker's gender plays no part there).
  for (const section of petClinic ? sections.slice(0, 1) : sections) {
    const people = petClinic ? PET_STAFF : category === 'barber' ? NAMES[section.gender].staff : NAMES[section.gender].staff.slice(0, 1);
    const sectionStaff = people.map(([name, title, titleEn]) => ({
      id: newId('e'), businessId, sectionId: section.id, name, title, titleEn, phone: null, gender: section.gender, showPhoto: false,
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
  // At a pet clinic the app bookings are grooming visits for the sample clients' pets, priced by size.
  const grooming = services.find((s) => s.sizePrices !== null);
  const petIds = new Map<string, string>(); // one id per pet, whatever the visit
  const petId = (phone: string) => petIds.get(phone) ?? petIds.set(phone, newId('q')).get(phone) as string;
  // Long enough for the longest service booked (a pet clinic's grooming).
  const slotDur = Math.max(dur, (grooming?.durationMin ?? 0) * MIN);
  const make = (startMs: number, who: typeof a, status: StoredBizBooking['status'], source: StoredBizBooking['source'],
    personName: string, personPhone: string | null): StoredBizBooking => {
    const client = source === 'app' && grooming ? PET_CLIENTS.find((c) => c.phone === personPhone) : undefined;
    const svc = client && grooming ? grooming : service;
    const end = startMs + svc.durationMin * MIN;
    return {
      id: newId('f'), businessId, serviceId: svc.id, staffId: who.id, roomId: null,
      start: new Date(startMs).toISOString(), end: new Date(end).toISOString(), busyUntil: new Date(end).toISOString(),
      status, source, personName: client ? client.name : personName, personPhone, personGender: section.gender, notes: '',
      price: client && svc.sizePrices ? svc.sizePrices[client.pet.size ?? 'medium'] : svc.price, lateCancel: false,
      ...(client ? { pet: { id: petId(client.phone), ...client.pet }, bookerName: client.owner } : null),
    };
  };

  const t = now.getTime();
  const done = make(floorTo(t - 120 * MIN, 30), a, 'completed', 'app', regular, '+966500000201');
  const walkIn = make(floorTo(t - 30 * MIN, 15), b, 'confirmed', 'walk_in', walkInName, null);
  const after = Math.max(t + 30 * MIN, Date.parse(walkIn.busyUntil));
  const upcoming: number[] = [];
  const today = riyadhDay(now);
  for (const day of [today, addDays(today, 1)]) {
    for (const [ws, we] of WINDOWS) {
      for (let s = at(day, ws); s + slotDur <= at(day, we) && upcoming.length < 2; s += 30 * MIN) {
        if (s >= after && (upcoming.length === 0 || s >= upcoming[0] + slotDur)) upcoming.push(s);
      }
    }
  }
  const bookings = [
    done, walkIn,
    make(upcoming[0], a, 'confirmed', 'app', regular, '+966500000201'),
    make(upcoming[1], b, 'confirmed', 'app', other, '+966500000202'),
  ];
  // A pet clinic's sample pets come with records from their owners and another clinic.
  const [lulu, raad] = PET_CLIENTS.map((c) => petIds.get(c.phone));
  const records = petClinic && lulu && raad ? seedClinicRecords(today, { lulu, raad }, newId) : [];
  return { services, staff, shifts, bookings, records };
}
