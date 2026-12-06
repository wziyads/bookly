import { useCallback, useSyncExternalStore } from 'react';

import type { Gender, GroupArrangement, Slot } from '@/data/types';

/** The choices of a booking in progress. Kept outside React so they survive the trip to sign-in. */
export interface Draft {
  staffId: string | 'any';
  day: string | null;
  slot: Slot | null;
  who: 'me' | 'guest';
  guest: { name: string; gender: Gender | null; phone: string };
  notes: string;
  /** At the business, or at home (only when the business and the service offer it). */
  where: 'shop' | 'home';
  /** For a home visit: the device location (null until the customer shares it) and the address line. */
  home: { lat: number | null; lng: number | null; address: string };
  /** At a pet clinic: the customer's pet the booking is for. */
  petId: string | null;
}

export const emptyDraft = (): Draft => ({
  staffId: 'any', day: null, slot: null, who: 'me', guest: { name: '', gender: null, phone: '' }, notes: '',
  where: 'shop', home: { lat: null, lng: null, address: '' }, petId: null,
});

const EMPTY: Draft = emptyDraft(); // one stable value for services with no draft
const drafts = new Map<string, Draft>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};

export const getDraft = (serviceId: string): Draft => drafts.get(serviceId) ?? EMPTY;

/** Merges a change into one service's draft. */
export function setDraft(serviceId: string, patch: Partial<Draft>): void {
  drafts.set(serviceId, { ...getDraft(serviceId), ...patch });
  emit();
}

/**
 * A booking request whose answer was lost (the connection dropped), so it may exist on the server.
 * Kept beside the draft so the next Confirm checks for it first, even after leaving the screen.
 */
export interface Attempt {
  start: string;
  /** Who it was for: the customer, or a guest by (trimmed) name. */
  forSelf: boolean;
  personName: string;
  staffId: string | 'any';
}
const attempts = new Map<string, Attempt>();

export const getAttempt = (serviceId: string): Attempt | null => attempts.get(serviceId) ?? null;
export const setAttempt = (serviceId: string, a: Attempt): void => { attempts.set(serviceId, a); };
export const clearAttempt = (serviceId: string): void => { attempts.delete(serviceId); };

/** Clears one service's draft and its unconfirmed attempt (after a booking succeeded). */
export function clearDraft(serviceId: string): void {
  attempts.delete(serviceId);
  if (drafts.delete(serviceId)) emit();
}

/** One person of a group in progress. `self`: the customer (name and gender from the profile). `key` tells cards apart. */
export interface GroupDraftPerson { key: string; self: boolean; name: string; gender: Gender | null; serviceId: string | null }
/** The choices of a group booking in progress, per business; `start` is the group's first start. */
export interface GroupDraft {
  people: GroupDraftPerson[];
  arrangement: GroupArrangement;
  day: string | null;
  start: string | null;
  notes: string;
  /** For the next person's key. */
  seq: number;
}

export const newGroupPerson = (n: number, self = false): GroupDraftPerson => ({ key: `p${n}`, self, name: '', gender: null, serviceId: null });
export const emptyGroupDraft = (): GroupDraft => ({
  people: [newGroupPerson(1, true), newGroupPerson(2)], arrangement: 'together', day: null, start: null, notes: '', seq: 2,
});

const EMPTY_GROUP: GroupDraft = emptyGroupDraft();
const groupDrafts = new Map<string, GroupDraft>();

export const getGroupDraft = (businessId: string): GroupDraft => groupDrafts.get(businessId) ?? EMPTY_GROUP;
/** Has anything been chosen yet for a group at this business? */
export const hasGroupDraft = (businessId: string): boolean => groupDrafts.has(businessId);

export function setGroupDraft(businessId: string, patch: Partial<GroupDraft>): void {
  groupDrafts.set(businessId, { ...getGroupDraft(businessId), ...patch });
  emit();
}

/** A group request whose answer was lost: its first start and size, checked against My Bookings before asking again. */
export interface GroupAttempt { start: string; size: number }
const groupAttempts = new Map<string, GroupAttempt>();
export const getGroupAttempt = (businessId: string): GroupAttempt | null => groupAttempts.get(businessId) ?? null;
export const setGroupAttempt = (businessId: string, a: GroupAttempt): void => { groupAttempts.set(businessId, a); };
export const clearGroupAttempt = (businessId: string): void => { groupAttempts.delete(businessId); };

/** Clears one business's group draft and its unconfirmed attempt (after the group was booked). */
export function clearGroupDraft(businessId: string): void {
  groupAttempts.delete(businessId);
  if (groupDrafts.delete(businessId)) emit();
}

/** The group draft for a business and an updater that merges a change into it. */
export function useGroupDraft(businessId: string): [GroupDraft, (patch: Partial<GroupDraft>) => void] {
  const draft = useSyncExternalStore(subscribe, () => getGroupDraft(businessId), () => getGroupDraft(businessId));
  const update = useCallback((patch: Partial<GroupDraft>) => setGroupDraft(businessId, patch), [businessId]);
  return [draft, update];
}

/**
 * The choices of a venue booking in progress, per venue: the date, the session, its sections, the guests (as typed), the
 * add-ons, the terms version accepted (null until accepted) and notes.
 */
export interface VenueDraft {
  day: string | null; sessionId: string | null; sectionIds: string[]; guests: string; addonIds: string[]; termsId: string | null; notes: string;
}
export const emptyVenueDraft = (): VenueDraft => ({ day: null, sessionId: null, sectionIds: [], guests: '', addonIds: [], termsId: null, notes: '' });
const EMPTY_VENUE: VenueDraft = emptyVenueDraft();
const venueDrafts = new Map<string, VenueDraft>();
export const getVenueDraft = (businessId: string): VenueDraft => venueDrafts.get(businessId) ?? EMPTY_VENUE;
export function setVenueDraft(businessId: string, patch: Partial<VenueDraft>): void {
  venueDrafts.set(businessId, { ...getVenueDraft(businessId), ...patch });
  emit();
}
/** A venue request whose answer was lost: its date, session and sections, checked against My Bookings before asking again. */
export interface VenueAttempt { day: string; sessionId: string; sectionIds: string[] }
const venueAttempts = new Map<string, VenueAttempt>();
export const getVenueAttempt = (businessId: string): VenueAttempt | null => venueAttempts.get(businessId) ?? null;
export const setVenueAttempt = (businessId: string, a: VenueAttempt): void => { venueAttempts.set(businessId, a); };
export const clearVenueAttempt = (businessId: string): void => { venueAttempts.delete(businessId); };
/** Clears one venue's draft and its unconfirmed attempt (after the booking succeeded). */
export function clearVenueDraft(businessId: string): void {
  venueAttempts.delete(businessId);
  if (venueDrafts.delete(businessId)) emit();
}
/** The venue draft for a business and an updater that merges a change into it. */
export function useVenueDraft(businessId: string): [VenueDraft, (patch: Partial<VenueDraft>) => void] {
  const draft = useSyncExternalStore(subscribe, () => getVenueDraft(businessId), () => getVenueDraft(businessId));
  const update = useCallback((patch: Partial<VenueDraft>) => setVenueDraft(businessId, patch), [businessId]);
  return [draft, update];
}

/** Forgets every draft and attempt: another customer must never see them (sign-out, a different user). */
export function clearAllDrafts(): void {
  attempts.clear();
  drafts.clear();
  groupAttempts.clear();
  groupDrafts.clear();
  venueAttempts.clear();
  venueDrafts.clear();
  emit();
}

export const resetDraftsForTests = clearAllDrafts;

/** The draft for a service and an updater that merges a change into it. */
export function useDraft(serviceId: string): [Draft, (patch: Partial<Draft>) => void] {
  const draft = useSyncExternalStore(subscribe, () => getDraft(serviceId), () => getDraft(serviceId));
  const update = useCallback((patch: Partial<Draft>) => setDraft(serviceId, patch), [serviceId]);
  return [draft, update];
}
