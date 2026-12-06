import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import type { Backend } from '@/data/backend';
import type { ClientPackage } from '@/data/bizTypes';
import { BizGate } from '@/features/biz/BizGate';
import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { businessSetup, renderInBusiness } from '@/test/biz';
import { renderWithProviders, TEST_NOW } from '@/test/render';

import { PackagesSection } from './PackagesSection';

const PHONE = '+966500000123';
const left = (form: keyof typeof ar.packages.left, n: string) => ar.packages.leftOf.replace('{{left}}', ar.packages.left[form].replace('{{n}}', n));

test('the owner records a package for the client, sees the sessions left, and closes it', async () => {
  const { backend, businessId } = await renderInBusiness(<BizGate><PackagesSection phone={PHONE} name="عميل الباقة" /></BizGate>);
  expect(await screen.findByText(ar.packages.none)).toBeTruthy();
  const save = jest.spyOn(backend.biz, 'savePackage');
  await fireEvent.press(screen.getByRole('button', { name: ar.packages.add }));
  const [service] = (await backend.biz.listServices(businessId)).filter((s) => s.active);
  await fireEvent.press(await screen.findByRole('button', { name: service.nameAr }));
  await fireEvent.changeText(screen.getByLabelText(ar.packages.sessionsLabel), '٤');
  await fireEvent.press(screen.getByRole('button', { name: ar.packages.expiry3 }));
  await fireEvent.press(screen.getByRole('button', { name: ar.packages.save }));
  // three calendar months from 22 November
  await waitFor(() => expect(save).toHaveBeenCalledWith(businessId, expect.objectContaining({ phone: PHONE, serviceId: service.id, sessions: 4, expiresOn: '2027-02-22' })));
  expect(await screen.findByText(left('few', '٤').replace('{{total}}', '٤'))).toBeTruthy();
  expect(screen.queryByText(ar.packages.expired)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: ar.packages.close }));
  await fireEvent.press(screen.getByRole('button', { name: ar.packages.closeConfirm }));
  expect(await screen.findByText(ar.packages.closed)).toBeTruthy();
  expect(screen.queryByText(ar.packages.closeTitle)).toBeNull();
  expect(screen.queryByRole('button', { name: ar.packages.close })).toBeNull();
});

test('presets are calendar months: from 31 January, one month ends on the last day of February (Review Focus 4)', async () => {
  const { backend, businessId } = await renderInBusiness(<BizGate><PackagesSection phone={PHONE} name="عميل" /></BizGate>,
    { now: () => new Date('2027-01-31T06:00:00Z') });
  await screen.findByText(ar.packages.none);
  const save = jest.spyOn(backend.biz, 'savePackage');
  const [service] = (await backend.biz.listServices(businessId)).filter((s) => s.active);
  const record = async (preset: 'expiry1' | 'expiry3' | 'expiry6') => {
    await fireEvent.press(screen.getByRole('button', { name: ar.packages.add }));
    await fireEvent.press(await screen.findByRole('button', { name: service.nameAr }));
    await fireEvent.changeText(screen.getByLabelText(ar.packages.sessionsLabel), '2');
    await fireEvent.press(screen.getByRole('button', { name: ar.packages[preset] }));
    await fireEvent.press(screen.getByRole('button', { name: ar.packages.save }));
    await waitFor(() => expect(screen.getByRole('button', { name: ar.packages.add })).toBeTruthy());
  };
  await record('expiry1');
  await record('expiry3');
  await record('expiry6');
  expect(save.mock.calls.map((c) => c[1].expiresOn)).toEqual(['2027-02-28', '2027-04-30', '2027-07-31']);
});

/** The client's packages as the server would list them, changed by `patch`, and a render of the section. */
async function withPackage(patch: Partial<ClientPackage>, now = () => new Date(TEST_NOW)) {
  const { backend, businessId } = await businessSetup();
  const [service] = (await backend.biz.listServices(businessId)).filter((s) => s.active);
  await backend.biz.savePackage(businessId, { phone: PHONE, name: 'عميل', serviceId: service.id, sessions: 2, expiresOn: '2026-12-22' });
  const real = backend.biz.packages.bind(backend.biz);
  jest.spyOn(backend.biz, 'packages').mockImplementation(async (...args: Parameters<Backend['biz']['packages']>) =>
    (await real(...args)).map((p) => ({ ...p, ...patch })));
  await renderWithProviders(<BizGate><PackagesSection phone={PHONE} name="عميل" /></BizGate>, { backend, now });
  await screen.findByText(ar.packages.title);
  return { backend };
}

test('an open package past its expiry says it expired, and offers no end', async () => {
  // 23 December in Riyadh: the day after the expiry
  await withPackage({}, () => new Date('2026-12-23T06:00:00Z'));
  expect(await screen.findByText(ar.packages.expired)).toBeTruthy();
  expect(screen.queryByText(ar.packages.closed)).toBeNull();
  expect(screen.queryByRole('button', { name: ar.packages.close })).toBeNull();
});

test('on its last day a package is still open and can be ended', async () => {
  await withPackage({}, () => new Date('2026-12-22T20:00:00Z')); // 23:00 on 22 December in Riyadh
  expect(await screen.findByRole('button', { name: ar.packages.close })).toBeTruthy();
  expect(screen.queryByText(ar.packages.expired)).toBeNull();
});

test('a package ended by the owner says ended, even past its expiry', async () => {
  await withPackage({ closed: true }, () => new Date('2026-12-23T06:00:00Z'));
  expect(await screen.findByText(ar.packages.closed)).toBeTruthy();
  expect(screen.queryByText(ar.packages.expired)).toBeNull();
  expect(screen.queryByRole('button', { name: ar.packages.close })).toBeNull();
});

test('a used-up package offers no end', async () => {
  await withPackage({ sessionsUsed: 2, sessionsLeft: 0 });
  expect(await screen.findByText(left('few', '٠').replace('{{total}}', '٢'))).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.packages.close })).toBeNull();
  expect(screen.queryByText(ar.packages.closed)).toBeNull();
  expect(screen.queryByText(ar.packages.expired)).toBeNull();
});

test('ending that fails shows why and keeps the dialog open; trying again ends it', async () => {
  const { backend } = await withPackage({});
  const close = jest.spyOn(backend.biz, 'closePackage').mockRejectedValueOnce(new AppError('network'));
  await fireEvent.press(await screen.findByRole('button', { name: ar.packages.close }));
  await fireEvent.press(screen.getByRole('button', { name: ar.packages.closeConfirm }));
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  expect(screen.getByText(ar.packages.closeTitle)).toBeTruthy();
  expect(close).toHaveBeenCalledTimes(1);
  // keeping the package clears the message for next time
  await fireEvent.press(screen.getByRole('button', { name: ar.packages.closeKeep }));
  await waitFor(() => expect(screen.queryByText(ar.packages.closeTitle)).toBeNull());
  await fireEvent.press(screen.getByRole('button', { name: ar.packages.close }));
  expect(screen.queryByText(ar.errors.network)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: ar.packages.closeConfirm }));
  await waitFor(() => expect(screen.queryByText(ar.packages.closeTitle)).toBeNull());
  expect(close).toHaveBeenCalledTimes(2);
  expect(await screen.findByText(ar.packages.closed)).toBeTruthy();
  expect(screen.queryByText(ar.errors.network)).toBeNull();
});

test('a closed business sells no package; one it sold can still be ended', async () => {
  const { backend, businessId } = await businessSetup();
  const [service] = (await backend.biz.listServices(businessId)).filter((s) => s.active);
  await backend.biz.savePackage(businessId, { phone: PHONE, name: 'عميل', serviceId: service.id, sessions: 4 });
  await backend.biz.closeBusiness(businessId);
  await renderWithProviders(<BizGate><PackagesSection phone={PHONE} name="عميل" /></BizGate>, { backend });
  expect(await screen.findByRole('button', { name: ar.packages.close })).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.packages.add })).toBeNull();
});
