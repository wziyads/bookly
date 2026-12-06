import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { isolateOther } from '@/lib/bidi';
import { AppError } from '@/lib/errors';
import { ownerWithStatus } from '@/test/biz';
import { renderWithProviders, TEST_NOW } from '@/test/render';
import { AppProviders } from '@/state/AppProviders';

import { StatusBanner } from './StatusBanner';

test('a rejected business\'s owner sees that it was not approved, and why', async () => {
  await renderWithProviders(<StatusBanner status="rejected" note="السجل التجاري لا يطابق الاسم" isOwner />);
  expect(screen.getByText(ar.biz.rejected)).toBeTruthy();
  expect(screen.getByText(ar.biz.reason.replace('{{note}}', 'السجل التجاري لا يطابق الاسم'))).toBeTruthy();
});

test('a suspended business\'s owner sees that customers cannot find it, and why', async () => {
  await renderWithProviders(<StatusBanner status="suspended" note="شكاوى متكررة" isOwner />);
  expect(screen.getByText(ar.biz.suspended)).toBeTruthy();
  expect(screen.getByText(ar.biz.reason.replace('{{note}}', 'شكاوى متكررة'))).toBeTruthy();
});

test('without a reason, only the headline shows', async () => {
  await renderWithProviders(<StatusBanner status="suspended" note="" isOwner />);
  expect(screen.getByText(ar.biz.suspended)).toBeTruthy();
  expect(screen.queryByText(/^السبب/)).toBeNull();
});

// Plan 32: the admin's reason is meant for the owner. The server already sends staff an empty note; the banner keeps it
// from anyone else too.
test.each(['rejected', 'suspended'] as const)('a %s business: staff see the headline without the reason; the owner sees both', async (status) => {
  const headline = status === 'rejected' ? ar.biz.rejected : ar.biz.suspended;
  const reason = ar.biz.reason.replace('{{note}}', 'شكاوى متكررة');
  const view = await renderWithProviders(<StatusBanner status={status} note="شكاوى متكررة" />);
  expect(screen.getByText(headline)).toBeTruthy();
  expect(screen.queryByText(reason)).toBeNull();
  await view.unmount();
  await renderWithProviders(<StatusBanner status={status} note="شكاوى متكررة" isOwner />);
  expect(screen.getByText(headline)).toBeTruthy();
  expect(screen.getByText(reason)).toBeTruthy();
});

test('a closed business says it is closed for good, with no reason and no button', async () => {
  await renderWithProviders(<StatusBanner status="closed" note="" isOwner />);
  expect(screen.getByText(ar.biz.closed)).toBeTruthy();
  expect(screen.queryByText(ar.biz.suspended)).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});

describe('resubmitting a rejected business', () => {
  const rejected = async (isOwner: boolean) => {
    const { backend, businessId } = await ownerWithStatus('rejected');
    const resubmit = jest.spyOn(backend.biz, 'resubmit');
    await renderWithProviders(<StatusBanner status="rejected" note="x" businessId={businessId} isOwner={isOwner} />, { backend });
    return { backend, businessId, resubmit };
  };

  test('the owner sees the hint and the button; pressing it resubmits and the business shows as pending', async () => {
    const { backend, businessId, resubmit } = await rejected(true);
    expect(screen.getByText(ar.biz.resubmitHint)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: ar.biz.resubmit }));
    await waitFor(() => expect(resubmit).toHaveBeenCalledWith(businessId));
    expect(await screen.findByText(ar.biz.pending)).toBeTruthy();
    expect(screen.queryByText(ar.biz.reason.replace('{{note}}', 'x'))).toBeNull();
    expect(screen.queryByRole('button', { name: ar.biz.resubmit })).toBeNull();
    expect((await backend.biz.myBusinesses())[0].status).toBe('pending');
  });

  test('a refused resubmission shows its error and keeps the button', async () => {
    const { resubmit } = await rejected(true);
    resubmit.mockRejectedValueOnce(new AppError('network'));
    await fireEvent.press(screen.getByRole('button', { name: ar.biz.resubmit }));
    expect(await screen.findByText(ar.errors.network)).toBeTruthy();
    expect(screen.getByRole('button', { name: ar.biz.resubmit })).toBeTruthy();
  });

  test('staff see no button', async () => {
    await rejected(false);
    expect(screen.getByText(ar.biz.rejected)).toBeTruthy();
    expect(screen.queryByRole('button', { name: ar.biz.resubmit })).toBeNull();
    expect(screen.queryByText(ar.biz.resubmitHint)).toBeNull();
    expect(screen.queryByText(ar.biz.reason.replace('{{note}}', 'x'))).toBeNull();
  });

  test('a pending business shows no button', async () => {
    const { backend, businessId } = await ownerWithStatus('pending');
    await renderWithProviders(<StatusBanner status="pending" businessId={businessId} isOwner />, { backend });
    expect(screen.queryByRole('button', { name: ar.biz.resubmit })).toBeNull();
  });

  test('a pending business with a kept note shows no reason', async () => {
    const { backend, businessId } = await ownerWithStatus('pending');
    await renderWithProviders(<StatusBanner status="pending" note="x" businessId={businessId} isOwner />, { backend });
    expect(screen.getByText(ar.biz.pending)).toBeTruthy();
    expect(screen.queryByText(ar.biz.reason.replace('{{note}}', 'x'))).toBeNull();
  });

  test('after a resubmission, a later rejection shows the headline, the reason and the button again', async () => {
    const { backend, businessId } = await ownerWithStatus('rejected');
    const banner = (status: 'pending' | 'rejected') => <StatusBanner status={status} note="x" businessId={businessId} isOwner />;
    const view = await renderWithProviders(banner('rejected'), { backend });
    const ui = (status: 'pending' | 'rejected') => (
      <AppProviders backend={backend} queryClient={view.queryClient} now={() => new Date(TEST_NOW)}>{banner(status)}</AppProviders>
    );
    await fireEvent.press(screen.getByRole('button', { name: ar.biz.resubmit }));
    expect(await screen.findByText(ar.biz.pending)).toBeTruthy();
    await view.rerender(ui('pending'));
    await view.rerender(ui('rejected'));
    expect(await screen.findByText(ar.biz.rejected)).toBeTruthy();
    expect(screen.getByText(ar.biz.reason.replace('{{note}}', isolateOther('x', 'ar')))).toBeTruthy();
    expect(screen.getByRole('button', { name: ar.biz.resubmit })).toBeTruthy();
  });
});
