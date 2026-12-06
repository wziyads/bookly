import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { dualDate } from '@/lib/dates';
import { AppError } from '@/lib/errors';
import { memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { AdminReviews } from './AdminReviews';

const openAll = async () => fireEvent.press(await screen.findByRole('radio', { name: ar.reviews.tabAll }));

test('an admin hides an abusive review and can show it again', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const spy = jest.spyOn(backend.admin, 'setReviewHidden');
  await renderWithProviders(<AdminReviews />, { backend, signedIn: true });
  await openAll();
  expect(await screen.findByText('قصة ممتازة وتعامل راقٍ، والمكان نظيف.')).toBeTruthy();
  await fireEvent.press(screen.getAllByRole('button', { name: ar.reviews.hide })[0]);
  await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.any(String), true));
  expect(await screen.findByText(ar.reviews.hiddenTag)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.show }));
  await waitFor(() => expect(spy).toHaveBeenLastCalledWith(expect.any(String), false));
});

test('older reviews are reached with "show more"', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const row = (n: number) => ({ id: `r${n}`, businessId: 'b', businessNameAr: 'منشأة', businessNameEn: '', rating: 4, body: `تقييم ${n}`, author: 'سارة',
    createdAt: '2026-11-20T10:00:00.000Z', reply: null, hidden: false, serviceNameAr: '', serviceNameEn: '', reports: 0, reasons: [], authorBlocked: false });
  jest.spyOn(backend.admin, 'listReviews').mockImplementation(async (_hidden, offset = 0) =>
    (offset === 0 ? Array.from({ length: 50 }, (_, i) => row(i)) : [row(99)]));
  await renderWithProviders(<AdminReviews />, { backend, signedIn: true });
  await screen.findByText('تقييم 0');
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.more }));
  expect(await screen.findByText('تقييم 99')).toBeTruthy();
});

describe('review rows', () => {
  const row = (over: object) => ({ id: 'r1', businessId: 'b', businessNameAr: 'منشأة', businessNameEn: '', rating: 4, body: 'رائع', author: 'سارة',
    createdAt: '2026-11-20T10:00:00.000Z', reply: null, hidden: false, serviceNameAr: '', serviceNameEn: '', reports: 0, reasons: [], authorBlocked: false, ...over });
  const show = async (r: object) => {
    const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
    jest.spyOn(backend.admin, 'listReviews').mockResolvedValue([row(r)]);
    await renderWithProviders(<AdminReviews />, { backend, signedIn: true });
    await screen.findByText('رائع');
  };

  test('the business reply shows under its label', async () => {
    await show({ reply: 'شكرًا' });
    expect(screen.getByText(ar.reviews.reply)).toBeTruthy();
    expect(screen.getByText('شكرًا')).toBeTruthy();
  });

  test('the service name shows under the business name, in the language of the app', async () => {
    await show({ serviceNameAr: 'قص شعر', serviceNameEn: 'Haircut' });
    expect(screen.getByText('قص شعر')).toBeTruthy();
  });

  test('an empty service name shows nothing', async () => {
    await show({ serviceNameAr: '', serviceNameEn: '' });
    expect(screen.queryByTestId('review-service')).toBeNull();
  });

  test('no reply shows neither', async () => {
    await show({});
    expect(screen.queryByText(ar.reviews.reply)).toBeNull();
  });

  test('the review date shows', async () => {
    await show({});
    expect(screen.getByText(dualDate('2026-11-20', 'ar', true))).toBeTruthy();
  });
});

test('the demo admin list names each review\'s service', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  await renderWithProviders(<AdminReviews />, { backend, signedIn: true });
  await openAll();
  expect(await screen.findByText('قصة ممتازة وتعامل راقٍ، والمكان نظيف.')).toBeTruthy();
  expect(screen.getByText('قص شعر')).toBeTruthy();
});

describe('reports', () => {
  const fresh = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const FAHAD = 'سريع ومرتب، لكن الانتظار طال قليلًا.';

  test('the reported tab is first: the reported review with its report count and reasons, and nothing else', async () => {
    await renderWithProviders(<AdminReviews />, { backend: fresh(), signedIn: true });
    expect(await screen.findByText(FAHAD)).toBeTruthy();
    expect(screen.getByText(new RegExp(ar.reviews.reportsLine.replace('{{count}}', '١')))).toBeTruthy();
    expect(screen.getByText(new RegExp(ar.reviews.reason.offensive))).toBeTruthy();
    expect(screen.queryByText('قصة ممتازة وتعامل راقٍ، والمكان نظيف.')).toBeNull();
    expect(screen.getByRole('radio', { name: ar.reviews.tabReported }).props.accessibilityState.selected).toBe(true);
  });

  test('keep clears the report and the tab says there is none', async () => {
    const backend = fresh();
    const spy = jest.spyOn(backend.admin, 'keepReview');
    await renderWithProviders(<AdminReviews />, { backend, signedIn: true });
    await screen.findByText(FAHAD);
    await fireEvent.press(screen.getByRole('button', { name: ar.reviews.keep }));
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(await screen.findByText(ar.reviews.noReports)).toBeTruthy();
  });

  test('removing a reply and blocking an author each ask first', async () => {
    const backend = fresh();
    const reply = jest.spyOn(backend.admin, 'removeReviewReply');
    const block = jest.spyOn(backend.admin, 'setReviewerBlocked');
    await renderWithProviders(<AdminReviews />, { backend, signedIn: true });
    await openAll();
    await screen.findByText('قصة ممتازة وتعامل راقٍ، والمكان نظيف.');
    await fireEvent.press(screen.getAllByRole('button', { name: ar.reviews.removeReply })[0]);
    expect(reply).not.toHaveBeenCalled();
    expect(await screen.findByText(ar.reviews.removeReplyConfirm)).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('confirm-dialog-keyboard')).getByRole('button', { name: ar.reviews.removeReply }));
    await waitFor(() => expect(reply).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText(ar.reviews.removeReplyConfirm)).toBeNull());

    await fireEvent.press(screen.getAllByRole('button', { name: ar.reviews.block })[0]);
    expect(block).not.toHaveBeenCalled();
    expect(await screen.findByText(ar.reviews.blockConfirm)).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('confirm-dialog-keyboard')).getByRole('button', { name: ar.reviews.block }));
    await waitFor(() => expect(block).toHaveBeenCalledWith(expect.any(String), true));
  });

  test('an action the server refuses says so, and the next one that works clears it', async () => {
    const backend = fresh();
    const keep = jest.spyOn(backend.admin, 'keepReview').mockRejectedValueOnce(new AppError('not_found'));
    jest.spyOn(backend.admin, 'setReviewerBlocked').mockRejectedValueOnce(new AppError('network'));
    await renderWithProviders(<AdminReviews />, { backend, signedIn: true });
    await screen.findByText(FAHAD);
    await fireEvent.press(screen.getByRole('button', { name: ar.reviews.keep }));
    expect(await screen.findByText(ar.errors.not_found)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: ar.reviews.block }));
    await fireEvent.press(within(screen.getByTestId('confirm-dialog-keyboard')).getByRole('button', { name: ar.reviews.block }));
    expect(await screen.findByText(ar.errors.network)).toBeTruthy();
    expect(screen.queryByText(ar.reviews.blockConfirm)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: ar.reviews.keep }));
    await waitFor(() => expect(keep).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(ar.reviews.noReports)).toBeTruthy();
  });

  test('a blocked author offers "allow"', async () => {
    const backend = fresh();
    jest.spyOn(backend.admin, 'listReviews').mockResolvedValue([{ id: 'r1', businessId: 'b', businessNameAr: 'منشأة', businessNameEn: '', rating: 4, body: 'رائع', author: 'سارة',
      createdAt: '2026-11-20T10:00:00.000Z', reply: null, hidden: false, serviceNameAr: '', serviceNameEn: '', reports: 1, reasons: ['other'], authorBlocked: true }]);
    await renderWithProviders(<AdminReviews />, { backend, signedIn: true });
    expect(await screen.findByRole('button', { name: ar.reviews.allow })).toBeTruthy();
  });

  test('with the gate off the screen is as before: no tabs, the full list, no report tools', async () => {
    const demo = fresh();
    const backend = { ...demo, capabilities: { ...demo.capabilities, reviewReports: false } };
    const list = jest.spyOn(backend.admin, 'listReviews');
    await renderWithProviders(<AdminReviews />, { backend, signedIn: true });
    expect(await screen.findByText('قصة ممتازة وتعامل راقٍ، والمكان نظيف.')).toBeTruthy();
    expect(list).toHaveBeenCalledWith(undefined, 0, false);
    expect(screen.queryByRole('radio', { name: ar.reviews.tabAll })).toBeNull();
    for (const label of [ar.reviews.keep, ar.reviews.removeReply, ar.reviews.block, ar.reviews.allow]) expect(screen.queryByRole('button', { name: label })).toBeNull();
  });
});
