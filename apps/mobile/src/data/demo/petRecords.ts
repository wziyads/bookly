import { addDays } from '@/lib/dates';

import { cleanRecord, newestFirst } from '../pets';
import type { PetRecord, PetRecordInput } from '../types';

/** A record as demo keeps it: the clinic that added it (null: the owner) with its names at the time. */
export interface StoredPetRecord {
  id: string; petId: string; kind: PetRecord['kind']; name: string; givenOn: string; nextDue: string | null; note: string;
  businessId: string | null; clinicNameAr: string | null; clinicNameEn: string | null; createdAt: string; updatedAt: string;
}

/** The record as a reader gets it; `names` replaces the stored clinic names (a clinic that still exists). */
export const toPetRecord = (r: StoredPetRecord, editable: boolean, names?: { nameAr: string; nameEn: string }): PetRecord => ({
  id: r.id, petId: r.petId, kind: r.kind, name: r.name, givenOn: r.givenOn, nextDue: r.nextDue, note: r.note,
  addedByOwner: r.businessId === null, businessId: r.businessId,
  clinicNameAr: r.businessId === null ? null : names?.nameAr ?? r.clinicNameAr, clinicNameEn: r.businessId === null ? null : names?.nameEn ?? r.clinicNameEn,
  editable, createdAt: r.createdAt, updatedAt: r.updatedAt,
});

export const sortRecords = <T extends PetRecord>(list: T[]): T[] => [...list].sort(newestFirst);

/** A new record (already checked) or the corrected values of an existing one. */
export function writeRecord(list: StoredPetRecord[], input: PetRecordInput, base: Pick<StoredPetRecord, 'id' | 'petId' | 'businessId' | 'clinicNameAr' | 'clinicNameEn'>, now: Date): StoredPetRecord {
  const values = cleanRecord(input);
  const at = now.toISOString();
  const existing = list.find((r) => r.id === base.id);
  if (existing) return Object.assign(existing, values, { updatedAt: at });
  const added: StoredPetRecord = { ...base, ...values, createdAt: at, updatedAt: at };
  list.push(added);
  return added;
}

/** Midday in Riyadh on a day, as the time a seeded record was entered. */
const enteredOn = (day: string) => new Date(`${day}T12:00:00+03:00`).toISOString();
const seeded = (id: string, petId: string, today: string, r: { kind: PetRecord['kind']; name: string; given: number; due?: number; note?: string },
  clinic: { id: string; nameAr: string; nameEn: string } | null): StoredPetRecord => {
  const givenOn = addDays(today, r.given);
  return {
    id, petId, kind: r.kind, name: r.name, givenOn, nextDue: r.due === undefined ? null : addDays(today, r.due), note: r.note ?? '',
    businessId: clinic?.id ?? null, clinicNameAr: clinic?.nameAr ?? null, clinicNameEn: clinic?.nameEn ?? null,
    createdAt: enteredOn(givenOn), updatedAt: enteredOn(givenOn),
  };
};

/**
 * The demo customer's first records, around `today`: لولو has a vaccine from the sample clinic, due in 10 days, and a
 * check-up her owner added; رعد a rabies shot his owner added. Only for the pets given (those still there).
 */
export function seedOwnerRecords(today: string, pets: { lulu?: string; raad?: string }, clinic: { id: string; nameAr: string; nameEn: string }): StoredPetRecord[] {
  const id = (n: number) => `33000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const out: StoredPetRecord[] = [];
  if (pets.lulu) {
    out.push(seeded(id(1), pets.lulu, today, { kind: 'vaccine', name: 'اللقاح الرباعي', given: -355, due: 10, note: 'دون أعراض جانبية' }, clinic));
    out.push(seeded(id(2), pets.lulu, today, { kind: 'checkup', name: 'فحص عام', given: -200 }, null));
  }
  if (pets.raad) out.push(seeded(id(3), pets.raad, today, { kind: 'vaccine', name: 'داء الكلب', given: -300, due: 65 }, null));
  return out;
}

/** Another clinic, for the sample clinic's view of a record it cannot correct. */
const OTHER_CLINIC = { nameAr: 'عيادة الواحة البيطرية', nameEn: 'Al Waha Vet Clinic' };

/**
 * The sample clinic's pets' records (another clinic's and their owners'), around `today`: لولو a check-up at another
 * clinic and a rabies shot her owner added; رعد a treatment his owner added.
 */
export function seedClinicRecords(today: string, pets: { lulu: string; raad: string }, newId: (kind: string) => string): StoredPetRecord[] {
  const other = { id: newId('b'), ...OTHER_CLINIC };
  return [
    seeded(newId('r'), pets.lulu, today, { kind: 'checkup', name: 'فحص عام', given: -150 }, other),
    seeded(newId('r'), pets.lulu, today, { kind: 'vaccine', name: 'داء الكلب', given: -330, due: 35 }, null),
    seeded(newId('r'), pets.raad, today, { kind: 'treatment', name: 'مضاد الطفيليات', given: -80, due: 10, note: 'قرص واحد' }, null),
  ];
}
