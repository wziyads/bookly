import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { BusinessDetail } from '@/data/types';
import { toAppError, type AppErrorCode } from '@/lib/errors';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { clearGroupAttempt, getGroupAttempt, setGroupAttempt, type GroupDraft } from '@/state/draft';
import { myBookingsQuery, qk, useCreateGroupBooking } from '@/state/queries';
import { useRequireAuth } from '@/state/useRequireAuth';

import { findExistingGroup, groupInput, isPeopleProblem, isTimeProblem, type Me } from './rules';

/** `earlier`: a lost earlier request turned out to be booked, at its own start (`start`). */
export type OnGroupDone = (start: string, earlier: boolean) => void;

/**
 * Confirm for a group, as for a single booking: a customer who is not signed in goes to sign in (coming back to
 * Confirm); one request per tap; a lost connection is checked against My Bookings before asking again. Refusals go
 * where they belong: about the people back to People, about the time back to Time; the rest stay on Confirm.
 */
export function useSubmitGroup({ business, draft, me, onDone, onPeopleProblem, onTimeProblem }: {
  business: BusinessDetail;
  draft: GroupDraft;
  me: Me | null;
  onDone: OnGroupDone;
  onPeopleProblem: (code: AppErrorCode) => void;
  onTimeProblem: (code: AppErrorCode) => void;
}) {
  const backend = useBackend();
  const qc = useQueryClient();
  const create = useCreateGroupBooking();
  const { status } = useAuth();
  const requireAuth = useRequireAuth();
  const busy = useRef(false);
  const [loading, setLoading] = useState(false);
  const [waiting, setWaiting] = useState(false); // pressed while the session was still being read
  const [error, setError] = useState<AppErrorCode | null>(null);
  const returnTo = `/group/${business.id}?step=confirm`;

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
      requireAuth(returnTo, { replace: true });
      return;
    }
    const input = groupInput(business, draft, me);
    if (!input) return;
    busy.current = true;
    setLoading(true);
    setError(null);
    try {
      const attempt = getGroupAttempt(business.id);
      if (attempt) {
        const rows = await qc.fetchQuery({ ...myBookingsQuery(backend, true), staleTime: 0 });
        if (findExistingGroup(rows, business.id, attempt)) {
          void qc.invalidateQueries({ queryKey: qk.slots });
          void qc.invalidateQueries({ queryKey: qk.myBookings });
          void qc.invalidateQueries({ queryKey: qk.searchAll });
          onDone(attempt.start, Date.parse(attempt.start) !== Date.parse(input.start) || attempt.size !== input.people.length);
          return;
        }
        clearGroupAttempt(business.id);
      }
      try {
        await create.mutateAsync(input);
        onDone(input.start, false);
      } catch (e) {
        // The request may have reached the server; remember it so the next press checks first.
        if (toAppError(e).code === 'network') setGroupAttempt(business.id, { start: input.start, size: input.people.length });
        throw e;
      }
    } catch (e) {
      const code = toAppError(e).code;
      if (isTimeProblem(code)) {
        void qc.invalidateQueries({ queryKey: qk.slots });
        onTimeProblem(code);
      } else if (isPeopleProblem(code)) {
        onPeopleProblem(code);
      } else {
        setError(code);
        // The business stopped taking groups: reload it, which ends the flow.
        if (code === 'group_unavailable') void qc.invalidateQueries({ queryKey: qk.business(business.id) });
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
  }, [status, requireAuth, returnTo, business, draft, me, qc, backend, create, onDone, onPeopleProblem, onTimeProblem]);

  const clearError = useCallback(() => setError(null), []);
  return { submit, loading: loading || (waiting && status === 'loading'), error, clearError };
}
