import type { BizBooking } from '@/data/bizTypes';

import type { Backend } from '@/data/backend';

import { affectedCount, bookingsAhead, countAffected } from './attention';

const b = (start: string, conflict: boolean) => ({ start, conflict }) as BizBooking;

test('counts upcoming bookings that need attention, not past ones', () => {
  const now = new Date('2026-11-22T06:00:00Z');
  expect(affectedCount([b('2026-11-22T07:00:00Z', true), b('2026-11-22T05:00:00Z', true), b('2026-11-23T07:00:00Z', false)], now)).toBe(1);
});

describe('countAffected', () => {
  test('looks across the whole booking window in pieces the server accepts', async () => {
    const now = new Date('2026-11-22T06:00:00Z');
    const far = { start: '2027-01-01T07:00:00.000Z', conflict: true } as BizBooking; // 40 days ahead
    const bookings = jest.fn(async (_id: string, from: string, to: string) =>
      (Date.parse(far.start) >= Date.parse(from) && Date.parse(far.start) < Date.parse(to) ? [far] : []));
    const backend = { biz: { getSettings: async () => ({ maxDaysAhead: 60 }), bookings } } as unknown as Backend;
    expect(await countAffected(backend, 'b', now)).toBe(1);
    const spans = bookings.mock.calls.map(([, from, to]) => [Date.parse(from), Date.parse(to)]);
    for (const [from, to] of spans) expect(to - from).toBeLessThanOrEqual(31 * 86_400_000);
    expect(Math.max(...spans.map(([, to]) => to))).toBeGreaterThanOrEqual(Date.parse('2027-01-21T00:00:00+03:00'));
  });
});

describe('bookingsAhead', () => {
  const now = new Date('2026-11-22T06:00:00Z');
  /** A row as a piece answers it: `start` names the piece, so the two copies of a booking that spans two pieces differ. */
  const row = (id: string, piece: string) => ({ id, start: piece }) as BizBooking;
  /**
   * A fake server: each piece answers after a delay (later pieces sooner), in its own order, and counts the calls in flight.
   * `askedAtFailure`: how many pieces had been asked for when the failing one failed.
   */
  const fakeServer = (failFrom?: string) => {
    let inFlight = 0;
    let peak = 0;
    let asked = 0;
    let askedAtFailure: number | null = null;
    const answers = new Map<string, BizBooking[]>();
    const bookings = jest.fn(async (_id: string, from: string, _to: string): Promise<BizBooking[]> => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      const i = asked++;
      await new Promise((r) => setTimeout(r, 2 * (13 - i)));
      inFlight -= 1;
      if (from === failFrom) { askedAtFailure = asked; throw new Error('piece failed'); }
      // The server's own order (not sorted by id), and the last row of each piece shows up again at the start of the next one.
      const rows = [row(`p${i}-b`, from), row(`p${i}-a`, from), row(`p${i}-edge`, from)];
      const out = i > 0 ? [row(`p${i - 1}-edge`, from), ...rows] : rows;
      answers.set(from, out);
      return out;
    });
    return {
      bookings, peak: () => peak, inFlight: () => inFlight, askedAtFailure: () => askedAtFailure, answers,
      backend: { biz: { bookings } } as unknown as Backend,
    };
  };

  test('asks for a year in pieces, at most four at a time, and keeps the sequential order without repeats', async () => {
    const server = fakeServer();
    const got = await bookingsAhead(server.backend, 'b', now, 365);
    const froms = server.bookings.mock.calls.map(([, from]) => from);
    // 365 days ahead (366 with today) in 31-day pieces: 12, four of them in flight at once.
    expect(froms.length).toBe(12);
    expect(server.peak()).toBe(4);
    // What asking one piece after another gives: piece order, the server's order within a piece, each id once.
    const sorted = [...froms].sort((x, y) => Date.parse(x) - Date.parse(y));
    const sequential: BizBooking[] = [];
    const seen = new Set<string>();
    for (const from of sorted) {
      for (const b of server.answers.get(from) ?? []) if (!seen.has(b.id)) { seen.add(b.id); sequential.push(b); }
    }
    expect(got).toEqual(sequential);
    expect(got.map((b) => b.id).slice(0, 4)).toEqual(['p0-b', 'p0-a', 'p0-edge', 'p1-b']);
    // A booking in two pieces is kept as the earlier piece answered it.
    expect(got.find((b) => b.id === 'p0-edge')!.start).toBe(sorted[0]);
    // The pieces cover the year back to back.
    const spans = server.bookings.mock.calls.map(([, from, to]) => [Date.parse(from), Date.parse(to)]).sort((x, y) => x[0] - y[0]);
    for (let k = 1; k < spans.length; k++) expect(spans[k][0]).toBe(spans[k - 1][1]);
  });

  test('one piece that fails fails the whole call, and no piece is asked for after it', async () => {
    const probe = fakeServer();
    await bookingsAhead(probe.backend, 'b', now, 365);
    const fifth = probe.bookings.mock.calls[4][1];
    const server = fakeServer(fifth);
    await expect(bookingsAhead(server.backend, 'b', now, 365)).rejects.toThrow('piece failed');
    // Let the pieces already in flight finish: none of them starts another.
    while (server.inFlight() > 0) await new Promise((r) => setTimeout(r, 5));
    expect(server.askedAtFailure()).not.toBeNull();
    expect(server.bookings).toHaveBeenCalledTimes(server.askedAtFailure()!);
    expect(server.bookings.mock.calls.length).toBeLessThan(12);
  });
});
