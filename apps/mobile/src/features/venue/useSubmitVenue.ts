import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { VenueBooking, VenueBookingInput } from '@/data/types';
import { toAppError, type AppErrorCode } from '@/lib/errors';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { clearVenueAttempt, getVenueAttempt, setVenueAttempt } from '@/state/draft';
import { myVenueBookingsQuery, qk, useCreateVenueBooking } from '@/state/queries';
import { useRequireAuth } from '@/state/useRequireAuth';

import { findExistingVenue, stepForCode, type VenueStep } from './flowRules';

/**
 * Confirm for a venue, as for other bookings: a customer who is not signed in goes to sign in (coming back to the
 * summary); one request per tap; a lost connection is checked against My Bookings before asking again. A refusal
 * about the session, the date, the guests, the add-ons, the terms or the price reloads what it is about and sends the
 * customer back to that step (`onProblem`); the rest stay on the summary. `onDone` gets the booking found after a lost
 * answer (what was booked, for the done screen), and `earlier` when its date or session is not the one now chosen.
 */
export function useSubmitVenue({ businessId, input, onDone, onProblem }: {
  businessId: string;
  input: VenueBookingInput | null;
  onDone: (earlier: boolean, found?: VenueBooking) => void;
  onProblem: (step: VenueStep, code: AppErrorCode) => void;
}) {
  const backend = useBackend();
  const qc = useQueryClient();
  const create = useCreateVenueBooking();
  const { status } = useAuth();
  const requireAuth = useRequireAuth();
  const busy = useRef(false);
  const [loading, setLoading] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<AppErrorCode | null>(null);
  const returnTo = `/venue/${businessId}?step=summary`;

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
      requireAuth(returnTo, { replace: true });
      return;
    }
    if (!input) return;
    busy.current = true;
    setLoading(true);
    setError(null);
    try {
      const attempt = getVenueAttempt(businessId);
      if (attempt) {
        const rows = await qc.fetchQuery({ ...myVenueBookingsQuery(backend, true), staleTime: 0 });
        const found = findExistingVenue(rows, businessId, attempt);
        if (found) {
          void qc.invalidateQueries({ queryKey: qk.slots });
          void qc.invalidateQueries({ queryKey: qk.myBookings });
          onDone(attempt.day !== input.day || attempt.sessionId !== input.sessionId, found);
          return;
        }
        clearVenueAttempt(businessId);
      }
      try {
        await create.mutateAsync(input);
        onDone(false);
      } catch (e) {
        if (toAppError(e).code === 'network') setVenueAttempt(businessId, { day: input.day, sessionId: input.sessionId });
        throw e;
      }
    } catch (e) {
      const code = toAppError(e).code;
      const step = stepForCode(code);
      if (step) {
        // What the refusal is about is read again: the day's sessions and prices, or the venue's add-ons and terms.
        void qc.invalidateQueries({ queryKey: qk.slots });
        if (step === 'addons' || step === 'terms' || step === 'summary') void qc.invalidateQueries({ queryKey: qk.venue(businessId) });
        onProblem(step, code);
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
  }, [status, requireAuth, returnTo, input, businessId, qc, backend, create, onDone, onProblem]);

  const clearError = useCallback(() => setError(null), []);
  return { submit, loading: loading || (waiting && status === 'loading'), error, clearError };
}
