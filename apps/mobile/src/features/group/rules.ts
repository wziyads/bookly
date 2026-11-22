import type { BusinessDetail, Gender, GroupBookingInput, GroupQuery, MyBooking, Service } from '@/data/types';
import { t } from '@/i18n';
import { isSlotGone, type AppErrorCode } from '@/lib/errors';
import { NAME_MAX } from '@/lib/names';
import type { GroupAttempt, GroupDraft, GroupDraftPerson } from '@/state/draft';

export type GroupStep = 'people' | 'arrangement' | 'time' | 'confirm';
export const GROUP_STEPS: GroupStep[] = ['people', 'arrangement', 'time', 'confirm'];
export const MIN_PEOPLE = 2;
export const MAX_PEOPLE = 6;

/** The signed-in customer as a person of the group; null until known (signed out). */
export interface Me { name: string; gender: Gender | null }

/** Who a person is now: "me" from the profile (unknown before sign-in), a guest as typed. */
export function personOf(p: GroupDraftPerson, me: Me | null): { name: string | null; gender: Gender | null } {
  if (p.self) return { name: me?.name.trim() || null, gender: me?.gender ?? null };
  return { name: p.name.trim(), gender: p.gender };
}

/** The services a person may have: those of their gender's section; "me" before sign-in sees all (checked after). */
export const servicesFor = (business: BusinessDetail, gender: Gender | null, self: boolean): Service[] =>
  gender ? business.services.filter((s) => s.gender === gender) : self ? business.services : [];

/** What is wrong with one person; `name` may also be 'duplicate' (the same name twice in the group). */
export interface PersonErrors { name?: AppErrorCode; gender?: true; service?: true; section?: 'gender_section' }

/** Per person: name (guests), gender (guests), a service of their section, and a name nobody else in the group has. */
export function peopleErrors(draft: GroupDraft, business: BusinessDetail, me: Me | null): PersonErrors[] {
  const who = draft.people.map((p) => personOf(p, me));
  const count = new Map<string, number>();
  for (const { name } of who) if (name) count.set(name.toLowerCase(), (count.get(name.toLowerCase()) ?? 0) + 1);
  return draft.people.map((p, i) => {
    const { name, gender } = who[i];
    const service = business.services.find((s) => s.id === p.serviceId);
    const e: PersonErrors = {};
    if (!p.self) {
      if (!name) e.name = 'name_required';
      else if (name.length > NAME_MAX) e.name = 'too_long';
      if (!gender) e.gender = true;
    }
    if (!e.name && name && (count.get(name.toLowerCase()) ?? 0) > 1) e.name = 'duplicate';
    if (!service) e.service = true;
    else if (gender && gender !== service.gender) e.section = 'gender_section';
    return e;
  });
}

export const noErrors = (errors: PersonErrors[]): boolean => errors.every((e) => Object.keys(e).length === 0);

/** Where a returning customer resumes: the first step still missing something, else Confirm. */
export function firstIncomplete(d: GroupDraft, peopleOk: boolean): GroupStep {
  if (!peopleOk) return 'people';
  if (d.day === null || d.start === null) return 'time';
  return 'confirm';
}

/**
 * What group times are asked for (without the day); null while a person has no service or a guest no gender.
 * "Me" before sign-in browses the service's own section, as a single booking does; checked after sign-in.
 */
export function groupQuery(business: BusinessDetail, d: GroupDraft, me: Me | null): Omit<GroupQuery, 'day'> | null {
  const people: GroupQuery['people'] = [];
  for (const p of d.people) {
    const service = business.services.find((s) => s.id === p.serviceId);
    if (!service) return null;
    const gender = p.self ? me?.gender ?? service.gender : p.gender;
    if (!gender) return null;
    people.push({ serviceId: service.id, gender });
  }
  return { businessId: business.id, arrangement: d.arrangement, people };
}

/** What is sent to book; null when the draft is not ready or "me" is not known yet. */
export function groupInput(business: BusinessDetail, d: GroupDraft, me: Me | null): GroupBookingInput | null {
  if (!d.start || d.people.length < MIN_PEOPLE || d.people.length > MAX_PEOPLE) return null;
  const people: GroupBookingInput['people'] = [];
  for (const p of d.people) {
    if (!p.serviceId) return null;
    if (p.self) {
      if (!me) return null;
      people.push({ serviceId: p.serviceId, name: me.name.trim(), gender: me.gender, self: true });
    } else {
      if (!p.gender) return null;
      people.push({ serviceId: p.serviceId, name: p.name.trim(), gender: p.gender, self: false });
    }
  }
  const notes = d.notes.trim();
  return { businessId: business.id, start: d.start, arrangement: d.arrangement, people, ...(notes ? { notes } : null) };
}

/** Refusals about the people: back to the people step. */
const PEOPLE_CODES: readonly AppErrorCode[] = ['duplicate', 'name_required', 'too_long', 'gender_required', 'gender_section', 'gender_staff'];
export const isPeopleProblem = (code: AppErrorCode): boolean => PEOPLE_CODES.includes(code);
/** Refusals about the time (taken meanwhile, someone booked elsewhere then): back to the time step. */
const TIME_CODES: readonly AppErrorCode[] = ['off_grid', 'person_busy', 'too_far'];
export const isTimeProblem = (code: AppErrorCode): boolean => isSlotGone(code) || TIME_CODES.includes(code);

/** A refusal in the group's words where they differ from a single booking's. */
export const groupErrorText = (code: AppErrorCode): string =>
  t(`group.errors.${code}`, { defaultValue: t(`errors.${code}`, { defaultValue: t('errors.unknown') }) });

/** A group at this business booked by a lost request: same first start and size, still confirmed. */
export function findExistingGroup(rows: MyBooking[], businessId: string, attempt: GroupAttempt): string | null {
  const at = Date.parse(attempt.start);
  const groups = new Map<string, MyBooking[]>();
  for (const r of rows) {
    if (!r.groupId || r.businessId !== businessId || r.status !== 'confirmed') continue;
    groups.set(r.groupId, [...(groups.get(r.groupId) ?? []), r]);
  }
  for (const [id, people] of groups) {
    const first = Math.min(...people.map((r) => Date.parse(r.start)));
    if (first === at && (people[0].groupSize ?? people.length) === attempt.size) return id;
  }
  return null;
}
