import type { AppErrorCode } from '@/lib/errors';

import {
  PET_RECORD_KINDS, PET_SEXES, PET_SIZES, PET_SPECIES, type PetInput, type PetRecord, type PetRecordInput, type PetRecordKind, type PetSex, type PetSize,
  type PetSpecies, type Service, type SizePrices,
} from './types';

/** The limits the database keeps for pets (0037); demo and live check the same before saving. */
export const PET_LIMITS = { nameMax: 40, breedMax: 40, weightMin: 0.05, weightMax: 150, maxPets: 20 } as const;
/** Each size price: 0 to 10,000 SAR, at most two decimals (0037). */
export const SIZE_PRICE_MAX = 10_000;

const isDay = (d: unknown): d is string =>
  typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

/** What is stored for a pet: name and breed trimmed (an empty breed is none), the weight to two decimals, defaults for what was left out. */
export interface CleanPet { name: string; species: PetSpecies; breed: string; birthDate: string | null; sex: PetSex; weightKg: number | null; size: PetSize }
export function cleanPet(p: PetInput): CleanPet {
  const w = p.weightKg;
  return {
    name: (p.name ?? '').trim(), species: p.species, breed: (p.breed ?? '').trim(), birthDate: p.birthDate ?? null,
    sex: p.sex ?? 'unknown', weightKg: typeof w === 'number' ? Math.round(w * 100) / 100 : null, size: p.size,
  };
}

/** Why the database would refuse this pet, in its words, or null. `today` is the day in Riyadh. */
export function petProblem(input: PetInput, today: string): AppErrorCode | null {
  const p = cleanPet(input);
  if (!p.name) return 'name_required';
  if (p.name.length > PET_LIMITS.nameMax || p.breed.length > PET_LIMITS.breedMax) return 'too_long';
  if (!PET_SPECIES.includes(p.species) || !PET_SIZES.includes(p.size) || !PET_SEXES.includes(p.sex)) return 'invalid';
  const w = input.weightKg;
  if (w !== undefined && w !== null && (typeof w !== 'number' || !Number.isFinite(w))) return 'invalid';
  if (p.weightKg !== null && (p.weightKg < PET_LIMITS.weightMin || p.weightKg > PET_LIMITS.weightMax)) return 'invalid';
  if (p.birthDate !== null && (!isDay(p.birthDate) || p.birthDate > today)) return 'invalid';
  return null;
}

/** What a pet's visit costs: the price for its size when the service has size prices, else the service's price. */
export const priceFor = (service: Pick<Service, 'price' | 'sizePrices'>, size: PetSize | null | undefined): number =>
  size && service.sizePrices ? service.sizePrices[size] : service.price;

/** Size prices from a stored value: all three sizes as numbers (numeric strings too), else null. */
export function toSizePrices(v: unknown): SizePrices | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const out = {} as SizePrices;
  for (const size of PET_SIZES) {
    const n = typeof o[size] === 'string' ? Number(o[size]) : o[size];
    if (typeof n !== 'number' || !Number.isFinite(n)) return null;
    out[size] = n;
  }
  return out;
}

/** Whole years and months from a birth date (YYYY-MM-DD) to `today`; null without a birth date or for one after today. */
export function petAge(birthDate: string | null, today: string): { years: number; months: number } | null {
  if (!isDay(birthDate) || birthDate > today) return null;
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  let months = (ty - by) * 12 + (tm - bm) - (td < bd ? 1 : 0);
  if (months < 0) months = 0;
  return { years: Math.floor(months / 12), months: months % 12 };
}

/** The limits the database keeps for pet records (0039); a clinic corrects its own record for 7 days. */
export const RECORD_LIMITS = { nameMax: 80, noteMax: 300, correctionDays: 7, maxPerPet: 200 } as const;

/** Control and direction-override characters: never in a name (shown in notifications); a note keeps its line breaks. */
const BAD_NAME_CHARS = /[\u0001-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;
const BAD_NOTE_CHARS = /[\u0001-\u0009\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;

/** What is stored for a record: name and note trimmed, no next due day and an empty note when left out. */
export interface CleanRecord { kind: PetRecordKind; name: string; givenOn: string; nextDue: string | null; note: string }
export const cleanRecord = (r: PetRecordInput): CleanRecord => ({
  kind: r.kind, name: (r.name ?? '').trim(), givenOn: r.givenOn, nextDue: r.nextDue ?? null, note: (r.note ?? '').trim(),
});

/**
 * Why the database would refuse this record, in its words and order, or null: a known kind, a name (at most 80), a note
 * of at most 300, no control or direction-override characters, a real day not after `today` (Riyadh), a next due day
 * after it.
 */
export function recordProblem(input: PetRecordInput, today: string): AppErrorCode | null {
  const r = cleanRecord(input);
  if (!PET_RECORD_KINDS.includes(r.kind)) return 'invalid';
  if (!r.name) return 'name_required';
  if (r.name.length > RECORD_LIMITS.nameMax || r.note.length > RECORD_LIMITS.noteMax) return 'too_long';
  if (BAD_NAME_CHARS.test(r.name) || BAD_NOTE_CHARS.test(r.note)) return 'invalid';
  if (!isDay(r.givenOn) || r.givenOn > today) return 'invalid';
  if (r.nextDue !== null && (!isDay(r.nextDue) || r.nextDue <= r.givenOn)) return 'invalid';
  return null;
}

/** The database's order for a pet's records: the latest day first, then the latest entry. */
export const newestFirst = (a: Pick<PetRecord, 'givenOn' | 'createdAt' | 'id'>, b: Pick<PetRecord, 'givenOn' | 'createdAt' | 'id'>): number =>
  b.givenOn.localeCompare(a.givenOn) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);

type Ordered = Pick<PetRecord, 'id' | 'kind' | 'name' | 'givenOn' | 'createdAt'>;
const later = (x: Ordered, r: Ordered): boolean =>
  x.givenOn !== r.givenOn ? x.givenOn > r.givenOn : x.createdAt !== r.createdAt ? x.createdAt > r.createdAt : x.id > r.id;
/**
 * The records a later one of the same kind and name replaces, as the database's _pet_record_superseded (later by day,
 * then by entry, then by id; the name in any letter case): their next due day no longer stands, and no reminder is sent.
 */
export function supersededIds(records: Ordered[]): Set<string> {
  const key = (r: Ordered) => `${r.kind}\u0000${r.name.toLowerCase()}`;
  return new Set(records.filter((r) => records.some((x) => x.id !== r.id && key(x) === key(r) && later(x, r))).map((r) => r.id));
}
