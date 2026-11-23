import { screen } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { demoOwner, SAMPLE_BARBER } from '@/test/biz';
import { renderWithProviders } from '@/test/render';

import { MyPackages } from './MyPackages';

test('a customer sees their open packages', async () => {
  const { backend, businessId } = await demoOwner();
  const [service] = (await backend.biz.listServices(businessId)).filter((s) => s.active);
  await backend.biz.savePackage(businessId, { phone: '0500000001', name: 'تجربة', serviceId: service.id, sessions: 2 });
  await renderWithProviders(<MyPackages />, { backend });
  expect(await screen.findByText(ar.packages.mine)).toBeTruthy();
  expect(screen.getByText(new RegExp(SAMPLE_BARBER.nameAr))).toBeTruthy();
  expect(screen.getByText(ar.packages.leftOf.replace('{{left}}', ar.packages.left.two).replace('{{total}}', '٢'))).toBeTruthy();
});

test('no packages, no card', async () => {
  const { backend } = await demoOwner();
  await renderWithProviders(<MyPackages />, { backend });
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText(ar.packages.mine)).toBeNull();
});
