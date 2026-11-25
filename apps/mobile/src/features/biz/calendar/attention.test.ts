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
  const row = (id: string) => ({ id }) as BizBooking;
  /** A fake server: each piece answers after a delay (later pieces sooner), in its own order, and counts the calls in flight. */
  const fakeServer = (failFrom?: string) => {
    let inFlight = 0;
    let peak = 0;
    let asked = 0;
    const answers = new Map<string, BizBooking[]>();
    const bookings = jest.fn(async (_id: string, from: string, _to: string): Promise<BizBooking[]> => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      const i = asked++;
      await new Promise((r) => setTimeout(r, 2 * (13 - i)));
      inFlight -= 1;
      if (from === failFrom) throw new Error('piece failed');
      // The server's own order (not sorted by id), and the last row of each piece shows up again at the start of the next one.
      const rows = [row(`p${i}-b`), row(`p${i}-a`), row(`p${i}-edge`)];
      const out = i > 0 ? [row(`p${i - 1}-edge`), ...rows] : rows;
      answers.set(from, out);
      return out;
    });
    return { bookings, peak: () => peak, answers, backend: { biz: { bookings } } as unknown as Backend };
  };

  test('asks for a year in pieces, at most four at a time, and keeps the sequential order without repeats', async () => {
    const server = fakeServer();
    const got = await bookingsAhead(server.backend, 'b', now, 365);
    const froms = server.bookings.mock.calls.map(([, from]) => from);
    expect(froms.length).toBeGreaterThanOrEqual(12);
    expect(server.peak()).toBeLessThanOrEqual(4);
    expect(server.peak()).toBeGreaterThan(1);
    // What asking one piece after another gives: piece order, the server's order within a piece, each id once.
    const sequential: BizBooking[] = [];
    const seen = new Set<string>();
    for (const from of [...froms].sort((x, y) => Date.parse(x) - Date.parse(y))) {
      for (const b of server.answers.get(from) ?? []) if (!seen.has(b.id)) { seen.add(b.id); sequential.push(b); }
    }
    expect(got.map((b) => b.id)).toEqual(sequential.map((b) => b.id));
    expect(got.map((b) => b.id).slice(0, 4)).toEqual(['p0-b', 'p0-a', 'p0-edge', 'p1-b']);
    // The pieces cover the year back to back.
    const spans = server.bookings.mock.calls.map(([, from, to]) => [Date.parse(from), Date.parse(to)]).sort((x, y) => x[0] - y[0]);
    for (let k = 1; k < spans.length; k++) expect(spans[k][0]).toBe(spans[k - 1][1]);
  });

  test('one piece that fails fails the whole call', async () => {
    const probe = fakeServer();
    await bookingsAhead(probe.backend, 'b', now, 365);
    const fifth = probe.bookings.mock.calls[4][1];
    await expect(bookingsAhead(fakeServer(fifth).backend, 'b', now, 365)).rejects.toThrow('piece failed');
  });
});
