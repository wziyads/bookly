import { useCallback, useSyncExternalStore } from 'react';

import type { Gender, Slot } from '@/data/types';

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
}

export const emptyDraft = (): Draft => ({
  staffId: 'any', day: null, slot: null, who: 'me', guest: { name: '', gender: null, phone: '' }, notes: '',
  where: 'shop', home: { lat: null, lng: null, address: '' },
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

/** Forgets every draft and attempt: another customer must never see them (sign-out, a different user). */
export function clearAllDrafts(): void {
  attempts.clear();
  drafts.clear();
  emit();
}

export const resetDraftsForTests = clearAllDrafts;

/** The draft for a service and an updater that merges a change into it. */
export function useDraft(serviceId: string): [Draft, (patch: Partial<Draft>) => void] {
  const draft = useSyncExternalStore(subscribe, () => getDraft(serviceId), () => getDraft(serviceId));
  const update = useCallback((patch: Partial<Draft>) => setDraft(serviceId, patch), [serviceId]);
  return [draft, update];
}
