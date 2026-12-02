import type { MyBooking, VenueBooking } from '@/data/types';

/** One past list as loaded so far: its rows (newest first, every page) and whether more pages exist. */
export interface PastInput<T> { rows: T[]; more: boolean }

const unique = <T extends { id: string }>(rows: T[]): T[] => {
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
};

/**
 * Which loaded past rows may be shown now. Each list is newest first and loads in pages, so a list with more pages could
 * still hold a row that belongs in front of the other list's older rows. The frontier is the latest start of the lists'
 * last loaded rows (lists with more pages); rows older than it wait, so nothing ever jumps up the list. A group the
 * ordinary list has not yet loaded whole waits too. `fetch` names the lists whose next page moves the frontier down.
 */
export function holdPast(
  ordinary: PastInput<MyBooking>,
  venue: PastInput<VenueBooking>,
): { rows: MyBooking[]; venue: VenueBooking[]; fetch: { ordinary: boolean; venue: boolean } } {
  const ord = unique(ordinary.rows);
  const ven = unique(venue.rows);
  const cutoff = (more: boolean, rows: { start: string }[]): number | null =>
    more && rows.length > 0 ? Date.parse(rows[rows.length - 1].start) : null;
  const co = cutoff(ordinary.more, ord);
  const cv = cutoff(venue.more, ven);
  const frontier = Math.max(co ?? -Infinity, cv ?? -Infinity);
  const shown = (r: { start: string }) => Date.parse(r.start) >= frontier;
  const loaded = new Map<string, number>();
  for (const r of ord) if (r.groupId) loaded.set(r.groupId, (loaded.get(r.groupId) ?? 0) + 1);
  const whole = (r: MyBooking) => !ordinary.more || !r.groupId || (loaded.get(r.groupId) ?? 0) >= (r.groupSize ?? 0);
  return {
    rows: ord.filter((r) => shown(r) && whole(r)),
    venue: ven.filter(shown),
    // A list with more pages and no cutoff (no rows yet) has nothing to compare, so it is the one to fetch.
    fetch: {
      ordinary: ordinary.more && (co === null || co === frontier),
      venue: venue.more && (cv === null || cv === frontier),
    },
  };
}
