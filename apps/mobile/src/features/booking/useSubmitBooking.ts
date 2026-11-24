import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { BookingInput, BusinessDetail, Service } from '@/data/types';
import { isSlotGone, toAppError, type AppErrorCode } from '@/lib/errors';
import { normalizeSaPhone } from '@/lib/phone';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { t } from '@/i18n';
import { clearAttempt, getAttempt, setAttempt, type Attempt, type Draft } from '@/state/draft';
import { myBookingsQuery, qk, useCreateBooking } from '@/state/queries';
import { useRequireAuth } from '@/state/useRequireAuth';

import { findExistingBooking } from './existingBooking';
import { isPlaceProblem } from './rules';
import type { SummaryData } from './Summary';

/**
 * What is sent to book; null when the draft is not ready. `atHome` adds the customer's location and address; `forPet`
 * (a pet clinic) books the draft's pet instead of a person; `visit` (a venue's site visit) is always the booker's own.
 */
export function bookingInput(service: Service, d: Draft, atHome = false, forPet = false, visit = false): BookingInput | null {
  if (!d.slot) return null;
  const input: BookingInput = { serviceId: service.id, start: d.slot.start };
  if (d.staffId !== 'any') input.staffId = d.staffId;
  if (forPet) {
    if (!d.petId) return null;
    input.petId = d.petId;
  } else if (d.who === 'guest' && !visit) {
    if (!d.guest.gender) return null;
    const phone = d.guest.phone.trim() ? normalizeSaPhone(d.guest.phone) : null;
    input.guest = { name: d.guest.name.trim(), gender: d.guest.gender, ...(phone ? { phone } : null) };
  }
  const notes = d.notes.trim();
  if (notes) input.notes = notes;
  if (atHome) {
    const { lat, lng } = d.home;
    const address = d.home.address.trim();
    if (lat === null || lng === null || !address) return null;
    input.home = { lat, lng, address };
  }
  return input;
}

/** What identifies a request: its start, who it is for (a pet by its name) and the chosen staff member. */
const whoOf = (input: BookingInput, staffId: Draft['staffId'], petName: string): Attempt => ({
  start: input.start,
  forSelf: !input.guest && !input.petId,
  personName: input.petId ? petName.trim() : input.guest?.name.trim() ?? '',
  staffId,
});

/** `earlier` is true when a lost earlier request turned out to be booked, for another time than the one now chosen. */
export type OnDone = (bookingId: string, summary: SummaryData, earlier: boolean) => void;

/**
 * Confirm: sends a customer who is not signed in to sign in (coming back to Confirm), books once per tap,
 * and sorts failures. A gone slot goes back to Time; a refused place (out of the area) goes back to Where.
 * A lost connection leaves an "unconfirmed attempt", and the next press first checks whether that booking
 * was made after all. Everything else stays on Confirm as a message.
 */
export function useSubmitBooking({ business, service, draft, atHome, forPet = false, visit = false, summary, meLabel, onDone, onSlotGone, onPlaceProblem }: {
  business: BusinessDetail;
  service: Service;
  draft: Draft;
  /** A home visit: the draft's location and address are sent. */
  atHome: boolean;
  /** A pet clinic: the draft's pet is booked (the summary's person is its name). */
  forPet?: boolean;
  /** A venue's site visit (0043): always the booker's own. */
  visit?: boolean;
  summary: SummaryData | null;
  /** How "for me" reads in a summary. */
  meLabel: string;
  onDone: OnDone;
  onSlotGone: (code: AppErrorCode) => void;
  onPlaceProblem: (code: AppErrorCode) => void;
}) {
  const backend = useBackend();
  const qc = useQueryClient();
  const create = useCreateBooking();
  const { status } = useAuth();
  const requireAuth = useRequireAuth();
  const busy = useRef(false);
  const [loading, setLoading] = useState(false);
  const [waiting, setWaiting] = useState(false); // pressed while the session was still being read
  const [error, setError] = useState<AppErrorCode | null>(null);
  const returnTo = `/book/${service.id}?businessId=${business.id}&step=confirm`;

  // A session that expired mid-booking is signed out by AuthProvider; send to sign-in once it has been.
  const authLost = useRef(false);
  const latest = useRef({ status, requireAuth });
  useEffect(() => {
    latest.current = { status, requireAuth };
    if (authLost.current && status !== 'ready' && status !== 'loading') {
      authLost.current = false;
      requireAuth(returnTo, { replace: true });
    }
  }, [status, requireAuth, returnTo]);

  const submit = useCallback(async () => {
    if (busy.current) return;
    if (status === 'loading') {
      setWaiting(true);
      return;
    }
    setWaiting(false);
    if (status !== 'ready') {
      // Replace, so no stale copy of this screen is left under the sign-in detour.
      requireAuth(returnTo, { replace: true });
      return;
    }
    const input = bookingInput(service, draft, atHome, forPet, visit);
    if (!input || !summary || !draft.slot) return;
    busy.current = true;
    setLoading(true);
    setError(null);
    try {
      const attempt = getAttempt(service.id);
      if (attempt) {
        const rows = await qc.fetchQuery({ ...myBookingsQuery(backend, true), staleTime: 0 });
        const found = findExistingBooking(rows, { businessId: business.id, serviceNameAr: service.nameAr, ...attempt });
        if (found) {
          void qc.invalidateQueries({ queryKey: qk.slots });
          void qc.invalidateQueries({ queryKey: qk.myBookings });
          void qc.invalidateQueries({ queryKey: qk.searchAll });
          const now = whoOf(input, draft.staffId, summary.person);
          // Tell the customer when what was booked is not what the screen now holds.
          const earlier = Date.parse(attempt.start) !== Date.parse(now.start)
            || attempt.forSelf !== now.forSelf
            || (!attempt.forSelf && attempt.personName.toLowerCase() !== now.personName.toLowerCase())
            || attempt.staffId !== now.staffId;
          // The summary is the booking that exists, never the draft or the attempt.
          onDone(found.id, {
            ...summary,
            slot: { start: found.start, end: found.end, staffIds: [] },
            person: found.forSelf ? meLabel : found.personName,
            staff: found.staffName || t(forPet ? 'booking.anyStaffClinic' : 'booking.anyStaff'),
            home: found.atHome ? { address: found.homeAddress ?? '', fee: found.travelFee } : null,
            price: found.price,
            // The size is only known for the pet now chosen.
            petSize: found.petId !== null && found.petId === draft.petId ? summary.petSize : null,
          }, earlier);
          return;
        }
        clearAttempt(service.id);
      }
      try {
        onDone(await create.mutateAsync(input), summary, false);
      } catch (e) {
        // The request may have reached the server; remember it so the next press checks first.
        if (toAppError(e).code === 'network') {
          setAttempt(service.id, whoOf(input, draft.staffId, summary.person));
        }
        throw e;
      }
    } catch (e) {
      const code = toAppError(e).code;
      if (isSlotGone(code)) {
        void qc.invalidateQueries({ queryKey: qk.slots });
        onSlotGone(code);
      } else if (isPlaceProblem(code)) {
        onPlaceProblem(code);
      } else {
        setError(code);
        if (code === 'auth_required') {
          authLost.current = true;
          const now = latest.current;
          if (now.status !== 'ready' && now.status !== 'loading') {
            authLost.current = false;
            now.requireAuth(returnTo, { replace: true });
          }
        }
      }
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [status, requireAuth, returnTo, service, draft, atHome, forPet, visit, summary, qc, backend, business.id, create, meLabel, onDone, onSlotGone, onPlaceProblem]);

  const clearError = useCallback(() => setError(null), []);
  return { submit, loading: loading || (waiting && status === 'loading'), error, clearError };
}
