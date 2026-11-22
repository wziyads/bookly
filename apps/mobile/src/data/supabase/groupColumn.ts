import type { SupabaseClient } from '@supabase/supabase-js';

import { isMissingColumn } from './mappers';

/**
 * businesses.group_bookings (0034), read on its own rather than in the business or settings select, so this build
 * keeps working against a database without group bookings: there it reads as off. Any other failure is returned as
 * the reply's error for the caller to raise. Once 0034 is live everywhere, the column can join the selects.
 */
export async function readGroupBookings(db: SupabaseClient, businessId: string): Promise<{ data: boolean; error: unknown; status?: number }> {
  const r = await db.from('businesses').select('group_bookings').eq('id', businessId).maybeSingle();
  if (r.error) return isMissingColumn(r.error) ? { data: false, error: null } : { data: false, error: r.error, status: r.status };
  return { data: (r.data as { group_bookings?: unknown } | null)?.group_bookings === true, error: null };
}
