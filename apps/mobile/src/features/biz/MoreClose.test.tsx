import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';
import { AppError } from '@/lib/errors';
import { bqk } from '@/state/bizQueries';
import { qk } from '@/state/queries';
import { businessSetup, renderAsStaff, renderInBusiness } from '@/test/biz';
import { renderWithProviders } from '@/test/render';

import { BizGate } from './BizGate';
import { More } from './More';

// Plan 54: the owner closes the business for good from More.
const view = () => <BizGate><More /></BizGate>;
const asked = () => screen.findByText(ar.closeBiz.title);

test('the owner sees the close button, last on the screen, as a danger button', async () => {
  await renderInBusiness(view());
  const button = await screen.findByRole('button', { name: ar.closeBiz.button });
  expect(button).toBeTruthy();
  // after the other buttons: reviews and customer mode come before it
  const labels = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel ?? '');
  expect(labels.indexOf(ar.closeBiz.button)).toBe(labels.length - 1);
  expect(screen.queryByText(ar.closeBiz.title)).toBeNull();
});

test('the dialog opens once the summary is in: the body and the upcoming count; no packages line without packages', async () => {
  const { backend, businessId } = await renderInBusiness(view());
  const summary = await backend.biz.closingSummary(businessId);
  expect(summary.upcoming).toBeGreaterThan(0);
  await fireEvent.press(await screen.findByRole('button', { name: ar.closeBiz.button }));
  await asked();
  expect(screen.getByText(ar.closeBiz.body)).toBeTruthy();
  const digits = String(summary.upcoming).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
  expect(screen.getByText(ar.closeBiz.upcoming.replace('{{count}}', digits))).toBeTruthy();
  expect(screen.queryByText(/باقات لم تنتهِ/)).toBeNull();
  expect(screen.getByRole('button', { name: ar.closeBiz.confirm })).toBeTruthy();
  expect(screen.getByRole('button', { name: ar.closeBiz.keep })).toBeTruthy();
});

test('packages with sessions left are counted too; with nothing upcoming there is no upcoming line', async () => {
  const { backend, businessId } = await renderInBusiness(view());
  jest.spyOn(backend.biz, 'closingSummary').mockResolvedValue({ upcoming: 0, packages: 2 });
  await fireEvent.press(await screen.findByRole('button', { name: ar.closeBiz.button }));
  await asked();
  expect(screen.getByText(ar.closeBiz.packages.replace('{{count}}', '٢'))).toBeTruthy();
  expect(screen.queryByText(/تُلغى حجوزاتها القادمة/)).toBeNull();
  expect(businessId).toBeTruthy();
});

test('keeping the business closes the dialog and changes nothing', async () => {
  const { backend, businessId } = await renderInBusiness(view());
  const close = jest.spyOn(backend.biz, 'closeBusiness');
  await fireEvent.press(await screen.findByRole('button', { name: ar.closeBiz.button }));
  await asked();
  await fireEvent.press(screen.getByRole('button', { name: ar.closeBiz.keep }));
  await waitFor(() => expect(screen.queryByText(ar.closeBiz.title)).toBeNull());
  expect(close).not.toHaveBeenCalled();
  expect((await backend.biz.myBusinesses()).find((b) => b.id === businessId)?.status).toBe('approved');
});

test('confirming closes it: the closed banner and the owner\'s line show, the button goes, and customers\' queries refresh', async () => {
  const { backend, businessId, queryClient } = await renderInBusiness(view());
  const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
  await fireEvent.press(await screen.findByRole('button', { name: ar.closeBiz.button }));
  await asked();
  await fireEvent.press(screen.getByRole('button', { name: ar.closeBiz.confirm }));
  expect(await screen.findByText(ar.biz.closed)).toBeTruthy();
  expect(screen.getByText(ar.closeBiz.ownerLine)).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('button', { name: ar.closeBiz.button })).toBeNull());
  expect(screen.queryByText(ar.closeBiz.title)).toBeNull();
  expect((await backend.biz.myBusinesses()).find((b) => b.id === businessId)?.status).toBe('closed');
  const keys = invalidate.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));
  for (const k of [qk.searchAll, qk.business(businessId), qk.venue(businessId), qk.reviewsAll, qk.slots, qk.myBookings, qk.nextFreeAll]) expect(keys).toContain(JSON.stringify(k));
});

test('a summary that cannot be read shows the error and opens no dialog', async () => {
  const { backend } = await renderInBusiness(view());
  jest.spyOn(backend.biz, 'closingSummary').mockRejectedValue(new AppError('network'));
  await fireEvent.press(await screen.findByRole('button', { name: ar.closeBiz.button }));
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  expect(screen.queryByText(ar.closeBiz.title)).toBeNull();
  expect(screen.getByRole('button', { name: ar.closeBiz.button })).toBeTruthy();
});

test('a refused closing shows the error and the dialog goes', async () => {
  const { backend } = await renderInBusiness(view());
  jest.spyOn(backend.biz, 'closeBusiness').mockRejectedValue(new AppError('network'));
  await fireEvent.press(await screen.findByRole('button', { name: ar.closeBiz.button }));
  await asked();
  await fireEvent.press(screen.getByRole('button', { name: ar.closeBiz.confirm }));
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  expect(screen.queryByText(ar.closeBiz.title)).toBeNull();
});

test('a business closed on another device meanwhile: the screen catches up, with no error', async () => {
  const { backend, businessId, queryClient } = await renderInBusiness(view());
  await fireEvent.press(await screen.findByRole('button', { name: ar.closeBiz.button }));
  await asked();
  await backend.biz.closeBusiness(businessId); // the other device
  const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
  await fireEvent.press(screen.getByRole('button', { name: ar.closeBiz.confirm }));
  expect(await screen.findByText(ar.biz.closed)).toBeTruthy();
  expect(screen.queryByText(ar.closeBiz.title)).toBeNull();
  expect(screen.queryByText(ar.errors.invalid_transition)).toBeNull();
  expect(screen.queryByRole('button', { name: ar.closeBiz.button })).toBeNull();
  expect(invalidate.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey))).toContain(JSON.stringify(bqk.mine));
});

test('a team member never sees the button', async () => {
  await renderAsStaff(view());
  await screen.findByText(ar.biz.roleStaff);
  expect(screen.queryByRole('button', { name: ar.closeBiz.button })).toBeNull();
});

test('a team member of a closed business sees that it is closed, without the line about deleting the account, and can leave', async () => {
  const { backend, businessId } = await businessSetup();
  const [own] = await backend.biz.myBusinesses();
  jest.spyOn(backend.biz, 'myBusinesses').mockResolvedValue([{ ...own, id: businessId, status: 'closed', role: 'staff', staffId: (await backend.biz.listStaff(businessId))[0].id }]);
  await renderWithProviders(view(), { backend });
  expect(await screen.findByText(ar.biz.closed)).toBeTruthy();
  expect(screen.queryByText(ar.closeBiz.ownerLine)).toBeNull();
  expect(screen.queryByRole('button', { name: ar.closeBiz.button })).toBeNull();
  expect(screen.getByRole('button', { name: ar.biz.leave })).toBeTruthy();
});

test('without the capability (the live app before 0066) there is no button', async () => {
  const { backend, render } = await businessSetup();
  (backend as { capabilities: { enText: boolean; closeBusiness: boolean } }).capabilities = { enText: true, closeBusiness: false };
  await render(view());
  await screen.findByText(ar.biz.roleOwner);
  expect(screen.queryByRole('button', { name: ar.closeBiz.button })).toBeNull();
});

test('in English the labels and the digits are English', async () => {
  const { backend, businessId } = await renderInBusiness(view(), { lang: 'en' });
  const summary = await backend.biz.closingSummary(businessId);
  await fireEvent.press(await screen.findByRole('button', { name: en.closeBiz.button }));
  expect(await screen.findByText(en.closeBiz.title)).toBeTruthy();
  expect(screen.getByText(en.closeBiz.body)).toBeTruthy();
  expect(screen.getByText(en.closeBiz.upcoming.replace('{{count}}', String(summary.upcoming)))).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: en.closeBiz.confirm }));
  expect(await screen.findByText(en.biz.closed)).toBeTruthy();
  expect(screen.getByText(en.closeBiz.ownerLine)).toBeTruthy();
});
