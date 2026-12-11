import { fireEvent, screen } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { businessSetup, renderInBusiness } from '@/test/biz';
import { mockRouter, renderWithProviders } from '@/test/render';

import { BizGate } from '../BizGate';
import { Manage } from './Manage';

test('lists services and staff, and opens the editors', async () => {
  await renderInBusiness(<BizGate><Manage /></BizGate>);
  await fireEvent.press(await screen.findByRole('button', { name: 'قص شعر' }));
  expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/biz/service/[id]', params: { id: expect.any(String) } });
  await fireEvent.press(screen.getAllByRole('button', { name: ar.bizEd.add })[0]);
  expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/biz/service/[id]', params: { id: 'new' } });
  expect(screen.getByRole('button', { name: 'خالد العتيبي' })).toBeTruthy();
});

test('an inactive service is labelled', async () => {
  const { backend, businessId, render } = await businessSetup();
  const [svc] = await backend.biz.listServices(businessId);
  await backend.biz.setServiceActive(svc.id, false);
  await render(<BizGate><Manage /></BizGate>);
  expect(await screen.findByText(ar.bizEd.inactive)).toBeTruthy();
});

test('a closed business: its services and team are listed, with nothing to add and no settings or hours', async () => {
  const { backend, businessId, render } = await businessSetup();
  await backend.biz.closeBusiness(businessId);
  await render(<BizGate><Manage /></BizGate>);
  expect(await screen.findByRole('button', { name: 'قص شعر' })).toBeTruthy();
  expect(screen.getByText(ar.biz.closed)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'خالد العتيبي' })).toBeTruthy(); // the owner can still take a team member off
  expect(screen.queryByRole('button', { name: ar.bizEd.add })).toBeNull();
  for (const name of [ar.bizHours.manageClosures, ar.bizHours.manageSettings]) expect(screen.queryByRole('button', { name })).toBeNull();
  expect(screen.queryByText(ar.bizHours.title)).toBeNull();
  expect(screen.getByRole('button', { name: ar.bizPhotos.manage })).toBeTruthy();
});

test('a closed venue has no venue setup to open', async () => {
  const { backend, businessId, render } = await businessSetup({ categorySlug: 'venue', serves: 'both' });
  await backend.biz.closeBusiness(businessId);
  await render(<BizGate><Manage /></BizGate>);
  expect(await screen.findByText(ar.biz.closed)).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.bizVenue.settingsRow })).toBeNull();
  expect(screen.queryByText(ar.bizVenue.section)).toBeNull();
});

// Plan 59 (0071): the owner's team list shows a member's job title in the app's language.
test("the team list shows a member's job title in the app's language", async () => {
  const { backend, businessId, render } = await businessSetup();
  const [m] = await backend.biz.listStaff(businessId);
  await backend.biz.saveStaff(businessId, { ...m, titleEn: 'Senior barber' });
  await render(<BizGate><Manage /></BizGate>);
  expect(await screen.findByRole('button', { name: m.name })).toBeTruthy();
  expect(screen.getByText(new RegExp(m.title))).toBeTruthy();
  expect(screen.queryByText(/Senior barber/)).toBeNull();
});

test("in English the team list shows the English job title, or the Arabic one where there is none", async () => {
  const { backend, businessId } = await businessSetup();
  const [first, second] = await backend.biz.listStaff(businessId);
  await backend.biz.saveStaff(businessId, { ...first, titleEn: 'Senior barber' });
  await backend.biz.saveStaff(businessId, { ...second, titleEn: '' });
  await renderWithProviders(<BizGate><Manage /></BizGate>, { backend, lang: 'en' });
  expect(await screen.findByText(/Senior barber/)).toBeTruthy();
  expect(screen.queryByText(new RegExp(first.title))).toBeNull();
  expect(screen.getByText(new RegExp(second.title))).toBeTruthy();
});
