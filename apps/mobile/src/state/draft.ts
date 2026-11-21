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
}

export const emptyDraft = (): Draft => ({
  staffId: 'any', day: null, slot: null, who: 'me', guest: { name: '', gender: null, phone: '' }, notes: '',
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

export function clearDraft(serviceId: string): void {
  if (drafts.delete(serviceId)) emit();
}

export function resetDraftsForTests(): void {
  drafts.clear();
  emit();
}

/** The draft for a service and an updater that merges a change into it. */
export function useDraft(serviceId: string): [Draft, (patch: Partial<Draft>) => void] {
  const draft = useSyncExternalStore(subscribe, () => getDraft(serviceId), () => getDraft(serviceId));
  const update = useCallback((patch: Partial<Draft>) => setDraft(serviceId, patch), [serviceId]);
  return [draft, update];
}
