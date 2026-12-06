import type { Backend } from './backend';

/**
 * make() returns a backend signed in as an admin, and nonAdmin() one signed in as a customer who is not.
 * Test support code: import from test files only.
 */
type Made = { backend: Backend; nonAdmin(): Promise<Backend> };

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'resolved';
  } catch (e) {
    return (e as { code?: string }).code ?? 'raw';
  }
}

/** `reviewReports`: the backend has 0067; `businessReports`: 0068. Their cases only read, and try what the database refuses. */
export function adminContract(name: string, make: () => Promise<Made>, opts: { reviewReports?: boolean; businessReports?: boolean } = {}): void {
  const reportTest = opts.reviewReports ? test : test.skip;
  const businessReportTest = opts.businessReports ? test : test.skip;
  describe(`${name} admin backend contract`, () => {
    reportTest('the review tools: a customer is refused, a review that is not there is not_found, the reported list is a list', async () => {
      const { backend, nonAdmin } = await make();
      const other = await nonAdmin();
      const none = '00000000-0000-4000-8000-000000000000';
      expect(await code(other.admin.keepReview(none))).toBe('forbidden');
      expect(await code(other.admin.removeReviewReply(none))).toBe('forbidden');
      expect(await code(other.admin.setReviewerBlocked(none, true))).toBe('forbidden');
      expect(await code(other.admin.listReviews(undefined, 0, true))).toBe('forbidden');
      expect(await code(backend.admin.keepReview(none))).toBe('not_found');
      expect(await code(backend.admin.removeReviewReply(none))).toBe('not_found');
      expect(await code(backend.admin.setReviewerBlocked(none, true))).toBe('not_found');
      const reported = await backend.admin.listReviews(undefined, 0, true);
      expect(reported.every((r) => r.reports > 0)).toBe(true);
      for (const r of await backend.admin.listReviews()) expect(r).toEqual(expect.objectContaining({ reports: expect.any(Number), reasons: expect.any(Array), authorBlocked: expect.any(Boolean) }));
    });

    businessReportTest('the business tools: a customer is refused, a business that is not there is not_found, the reported list is a list', async () => {
      const { backend, nonAdmin } = await make();
      const other = await nonAdmin();
      const none = '00000000-0000-4000-8000-000000000000';
      expect(await code(other.admin.keepBusiness(none))).toBe('forbidden');
      expect(await code(other.admin.listBusinessReports())).toBe('forbidden');
      expect(await code(backend.admin.keepBusiness(none))).toBe('not_found');
      for (const r of await backend.admin.listBusinessReports()) {
        expect(r).toEqual({ businessId: expect.any(String), nameAr: expect.any(String), nameEn: expect.any(String), reports: expect.any(Number), reasons: expect.any(Array) });
        expect(r.reports).toBeGreaterThan(0);
      }
    });

    test('a customer who is not an admin is refused', async () => {
      const other = await (await make()).nonAdmin();
      expect(await code(other.admin.listBusinesses())).toBe('forbidden');
      expect(await code(other.admin.saveCategory('spa', 'سبا', 'Spa'))).toBe('forbidden');
    });

    test('pending businesses come first; a status filter narrows the list', async () => {
      const { backend } = await make();
      const all = await backend.admin.listBusinesses();
      const firstOther = all.findIndex((b) => b.status !== 'pending');
      expect(all.slice(firstOther === -1 ? all.length : firstOther).every((b) => b.status !== 'pending')).toBe(true);
      const approved = await backend.admin.listBusinesses('approved');
      expect(approved.length).toBeGreaterThan(0);
      expect(approved.every((b) => b.status === 'approved')).toBe(true);
      expect(approved[0]).toEqual(expect.objectContaining({ ownerName: expect.any(String), crNumber: expect.any(String), upcoming: expect.any(Number) }));
    });

    test('suspending needs a reason, hides the business from search, and approving brings it back', async () => {
      const { backend } = await make();
      const listed = (await backend.searchBusinesses({ limit: 50 }))[0];
      expect(await code(backend.admin.setBusinessStatus(listed.id, 'suspended', '  '))).toBe('note_required');
      await backend.admin.setBusinessStatus(listed.id, 'suspended', 'فحص الشكاوى');
      try {
        expect((await backend.admin.listBusinesses('suspended')).find((b) => b.id === listed.id)?.statusNote).toBe('فحص الشكاوى');
        expect((await backend.searchBusinesses({ limit: 50 })).some((b) => b.id === listed.id)).toBe(false);
      } finally {
        await backend.admin.setBusinessStatus(listed.id, 'approved');
      }
      expect((await backend.searchBusinesses({ limit: 50 })).some((b) => b.id === listed.id)).toBe(true);
      expect(await code(backend.admin.setBusinessStatus(listed.id, 'approved'))).toBe('invalid_transition');
    });

    test('periods are ordered by start; a move of more than three days is invalid', async () => {
      const { backend } = await make();
      const periods = await backend.admin.listPeriods();
      expect(periods.length).toBeGreaterThan(0);
      expect([...periods].sort((a, b) => a.startsOn.localeCompare(b.startsOn))).toEqual(periods);
      const p = periods[0];
      const plus4 = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 4 * 86_400_000).toISOString().slice(0, 10);
      expect(await code(backend.admin.setPeriod(p.id, plus4(p.startsOn), plus4(p.endsOn)))).toBe('invalid');
    });

    test('a city outside Saudi Arabia is invalid', async () => {
      const { backend } = await make();
      expect(await code(backend.admin.saveCity({ slug: 'far-away', nameAr: 'بعيدة', nameEn: 'Far', lat: 40, lng: 44 }))).toBe('invalid');
      expect((await backend.admin.listCities()).length).toBeGreaterThan(0);
    });

    test('a renamed category shows to customers', async () => {
      const { backend } = await make();
      const before = (await backend.listCategories()).find((c) => c.slug === 'spa')!;
      await backend.admin.saveCategory('spa', 'سبا ومساج', 'Spa & massage');
      try {
        expect((await backend.listCategories()).find((c) => c.slug === 'spa')?.nameAr).toBe('سبا ومساج');
      } finally {
        await backend.admin.saveCategory('spa', before.nameAr, before.nameEn);
      }
    });
  });
}
