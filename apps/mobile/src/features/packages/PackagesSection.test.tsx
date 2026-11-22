import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { BizGate } from '@/features/biz/BizGate';
import { ar } from '@/i18n/ar';
import { renderInBusiness } from '@/test/biz';

import { PackagesSection } from './PackagesSection';

const left = (form: keyof typeof ar.packages.left, n: string) => ar.packages.leftOf.replace('{{left}}', ar.packages.left[form].replace('{{n}}', n));

test('the owner records a package for the client, sees the sessions left, and closes it', async () => {
  const { backend, businessId } = await renderInBusiness(<BizGate><PackagesSection phone="+966500000123" name="عميل الباقة" /></BizGate>);
  expect(await screen.findByText(ar.packages.none)).toBeTruthy();
  const save = jest.spyOn(backend.biz, 'savePackage');
  await fireEvent.press(screen.getByRole('button', { name: ar.packages.add }));
  const [service] = (await backend.biz.listServices(businessId)).filter((s) => s.active);
  await fireEvent.press(await screen.findByRole('button', { name: service.nameAr }));
  await fireEvent.changeText(screen.getByLabelText(ar.packages.sessionsLabel), '٤');
  await fireEvent.press(screen.getByRole('button', { name: ar.packages.expiry3 }));
  await fireEvent.press(screen.getByRole('button', { name: ar.packages.save }));
  await waitFor(() => expect(save).toHaveBeenCalledWith(businessId, expect.objectContaining({ phone: '+966500000123', serviceId: service.id, sessions: 4, expiresOn: '2027-02-20' })));
  expect(await screen.findByText(left('few', '٤').replace('{{total}}', '٤'))).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.packages.close }));
  await fireEvent.press(screen.getByRole('button', { name: ar.packages.closeConfirm }));
  expect(await screen.findByText(ar.packages.closed)).toBeTruthy();
});
