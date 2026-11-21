type Range = { start: string; end: string };

const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};
const toHHMM = (min: number) => {
  const m = min % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** Per weekday 0-6: all staff shifts united, overlapping or touching ranges merged. A shift that ends after midnight keeps its end ("16:00"-"01:00"). */
export function weeklyHours(shifts: { weekday: number; start: string; end: string }[]): Record<number, Range[]> {
  const out: Record<number, Range[]> = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  for (let day = 0; day < 7; day++) {
    const spans = shifts
      .filter((s) => s.weekday === day)
      .map((s) => {
        const a = toMin(s.start);
        const b = toMin(s.end);
        return { a, b: b <= a ? b + 1440 : b };
      })
      .sort((x, y) => x.a - y.a);
    const merged: { a: number; b: number }[] = [];
    for (const s of spans) {
      const last = merged[merged.length - 1];
      if (last && s.a <= last.b) last.b = Math.max(last.b, s.b);
      else merged.push({ ...s });
    }
    out[day] = merged.map((s) => ({ start: toHHMM(s.a), end: toHHMM(s.b) }));
  }
  return out;
}
