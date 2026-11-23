import type { Client } from './client';
import { toPetRecord } from './mappers';
import { createSupabaseBackend } from './supabaseBackend';

const PET = '00000000-0000-4000-8000-0000000000bb';
const REC = '00000000-0000-4000-8000-0000000000cc';
const BIZ = '00000000-0000-4000-8000-0000000000dd';
const codeOf = async (p: Promise<unknown>) => { try { await p; return 'resolved'; } catch (e) { return (e as { code: string }).code; } };

/** A fake whose rpc answers from `reply`; `signedIn: false` has no session. */
function fake(reply: (fn: string, args: unknown) => { data: unknown; error: unknown } = () => ({ data: [], error: null }), signedIn = true) {
  const rpc = jest.fn(async (fn: string, args: unknown) => reply(fn, args));
  const client = {
    auth: {
      getSession: async () => ({ data: { session: signedIn ? { user: { id: 'u' } } : null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    rpc,
    from: jest.fn(),
  } as unknown as Client;
  return { b: createSupabaseBackend('http://x', 'k', client), rpc };
}

const ROW = {
  id: REC, pet_id: PET, kind: 'vaccine', name: 'داء الكلب', given_on: '2026-01-26', next_due: '2027-01-26', note: 'دون أعراض',
  added_by_owner: false, business_id: BIZ, clinic_name_ar: 'عيادة رفيق', clinic_name_en: 'Rafiq', editable: false,
  created_at: '2026-01-26T06:00:00+00:00', updated_at: '2026-01-27T06:00:00+00:00',
};

describe('live pet records', () => {
  test('a record row maps to a PetRecord; an unknown kind and missing texts fall back safely', () => {
    expect(toPetRecord(ROW)).toEqual({
      id: REC, petId: PET, kind: 'vaccine', name: 'داء الكلب', givenOn: '2026-01-26', nextDue: '2027-01-26', note: 'دون أعراض',
      addedByOwner: false, businessId: BIZ, clinicNameAr: 'عيادة رفيق', clinicNameEn: 'Rafiq', editable: false,
      createdAt: '2026-01-26T06:00:00.000Z', updatedAt: '2026-01-27T06:00:00.000Z',
    });
    expect(toPetRecord({ ...ROW, kind: 'surgery', note: null, next_due: null, added_by_owner: true, business_id: null, clinic_name_ar: null, clinic_name_en: null, editable: true }))
      .toMatchObject({ kind: 'treatment', note: '', nextDue: null, addedByOwner: true, businessId: null, clinicNameAr: null, clinicNameEn: null, editable: true });
  });

  test("the owner's records come from my_pet_records; saving sends every argument to save_pet_record, checked first; deleting goes through delete_pet_record", async () => {
    const f = fake((fn) => ({ data: fn === 'my_pet_records' ? [ROW] : fn === 'save_pet_record' ? REC : null, error: null }));
    expect((await f.b.petRecords(PET)).map((r) => r.id)).toEqual([REC]);
    expect(f.rpc).toHaveBeenLastCalledWith('my_pet_records', { p_pet_id: PET });

    expect(await f.b.savePetRecord(PET, { kind: 'vaccine', name: ' داء الكلب ', givenOn: '2026-01-26' })).toBe(REC);
    expect(f.rpc).toHaveBeenLastCalledWith('save_pet_record', {
      p_pet_id: PET, p_kind: 'vaccine', p_name: 'داء الكلب', p_given_on: '2026-01-26', p_next_due: null, p_note: '', p_id: null,
    });
    await f.b.savePetRecord(PET, { id: REC, kind: 'checkup', name: 'فحص', givenOn: '2026-01-26', nextDue: '2026-07-26', note: ' x ' });
    expect(f.rpc).toHaveBeenLastCalledWith('save_pet_record', {
      p_pet_id: PET, p_kind: 'checkup', p_name: 'فحص', p_given_on: '2026-01-26', p_next_due: '2026-07-26', p_note: 'x', p_id: REC,
    });
    const calls = f.rpc.mock.calls.length;
    expect(await codeOf(f.b.savePetRecord(PET, { kind: 'vaccine', name: ' ', givenOn: '2026-01-26' }))).toBe('name_required');
    expect(await codeOf(f.b.savePetRecord(PET, { kind: 'vaccine', name: 'x', givenOn: '2026-01-26', nextDue: '2026-01-26' }))).toBe('invalid');
    expect(f.rpc.mock.calls.length).toBe(calls);

    await f.b.deletePetRecord(REC);
    expect(f.rpc).toHaveBeenLastCalledWith('delete_pet_record', { p_id: REC });
  });

  test('server refusals arrive as their codes; a project without records is not_supported; signed out it needs sign-in first', async () => {
    const refused = fake(() => ({ data: null, error: { message: 'APP:not_your_pet', code: 'P0001' } }));
    expect(await codeOf(refused.b.petRecords(PET))).toBe('not_your_pet');
    const missing = fake(() => ({ data: null, error: { message: 'Could not find the function public.my_pet_records(p_pet_id) in the schema cache', code: 'PGRST202' } }));
    expect(await codeOf(missing.b.petRecords(PET))).toBe('not_supported'); // since Plan 18: told apart, so only it hides the section
    const out = fake(undefined, false);
    expect(await codeOf(out.b.petRecords(PET))).toBe('auth_required');
    expect(await codeOf(out.b.savePetRecord(PET, { kind: 'vaccine', name: 'x', givenOn: '2026-01-26' }))).toBe('auth_required');
    expect(await codeOf(out.b.deletePetRecord(REC))).toBe('auth_required');
    expect(await codeOf(out.b.biz.clinicPetRecords(BIZ, PET))).toBe('auth_required');
    expect(out.rpc).not.toHaveBeenCalled();
  });

  test("a clinic's records come from clinic_pet_records; its record goes to save_clinic_record; no_visit arrives as itself", async () => {
    const f = fake((fn) => ({ data: fn === 'clinic_pet_records' ? [ROW] : REC, error: null }));
    expect((await f.b.biz.clinicPetRecords(BIZ, PET))[0]).toMatchObject({ id: REC, clinicNameAr: 'عيادة رفيق' });
    expect(f.rpc).toHaveBeenLastCalledWith('clinic_pet_records', { p_business_id: BIZ, p_pet_id: PET });
    expect(await f.b.biz.saveClinicRecord(BIZ, PET, { kind: 'vaccine', name: 'داء الكلب', givenOn: '2026-01-26', nextDue: '2027-01-26' })).toBe(REC);
    expect(f.rpc).toHaveBeenLastCalledWith('save_clinic_record', {
      p_business_id: BIZ, p_pet_id: PET, p_kind: 'vaccine', p_name: 'داء الكلب', p_given_on: '2026-01-26', p_next_due: '2027-01-26', p_note: '', p_id: null,
    });
    const calls = f.rpc.mock.calls.length;
    expect(await codeOf(f.b.biz.saveClinicRecord(BIZ, PET, { kind: 'vaccine', name: 'x', givenOn: '2999-01-01' }))).toBe('invalid');
    expect(f.rpc.mock.calls.length).toBe(calls);

    const refused = fake(() => ({ data: null, error: { message: 'APP:no_visit', code: 'P0001' } }));
    expect(await codeOf(refused.b.biz.saveClinicRecord(BIZ, PET, { kind: 'vaccine', name: 'x', givenOn: '2026-01-26' }))).toBe('no_visit');
  });
});

// Plan 18: only a missing function hides the pet page's records; it is told apart from every other failure.
test("the owner's records: a missing function is not_supported, anything else keeps its own code", async () => {
  const replies = [
    { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.my_pet_records(p_pet_id) in the schema cache' } },
    { data: null, error: { code: '42883', message: 'function my_pet_records(uuid) does not exist' } },
    { data: null, error: { code: 'P0001', message: 'APP:not_your_pet' } },
    { data: null, error: { code: 'XX000', message: 'boom' } },
  ];
  const f = fake(() => replies.shift()!);
  expect(await codeOf(f.b.petRecords(PET))).toBe('not_supported');
  expect(await codeOf(f.b.petRecords(PET))).toBe('not_supported');
  expect(await codeOf(f.b.petRecords(PET))).toBe('not_your_pet');
  expect(await codeOf(f.b.petRecords(PET))).toBe('unknown');
});
