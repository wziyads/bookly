import { act, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { demoOwner, SAMPLE_BARBER } from '@/test/biz';
import { renderWithProviders, setMockFocused } from '@/test/render';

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

test('coming back to Profile shows a package recorded meanwhile, without reloading on every render', async () => {
  const { backend, businessId } = await demoOwner();
  const [service, other] = (await backend.biz.listServices(businessId)).filter((s) => s.active);
  await backend.biz.savePackage(businessId, { phone: '0500000001', name: 'تجربة', serviceId: service.id, sessions: 2 });
  const read = jest.spyOn(backend, 'myPackages');
  await renderWithProviders(<MyPackages />, { backend });
  expect(await screen.findByText(new RegExp(service.nameAr))).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(1);

  // Away on another tab, the business records a second package; back on Profile it shows.
  await act(async () => { setMockFocused(false); });
  await backend.biz.savePackage(businessId, { phone: '0500000001', name: 'تجربة', serviceId: other.id, sessions: 4 });
  expect(screen.queryByText(new RegExp(other.nameAr))).toBeNull();
  await act(async () => { setMockFocused(true); });
  expect(await screen.findByText(new RegExp(other.nameAr))).toBeTruthy();
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
});
