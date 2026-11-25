import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { BizGate } from '@/features/biz/BizGate';
import { ar } from '@/i18n/ar';
import { DEMO_USER, demoOwner, renderInBusiness } from '@/test/biz';
import { renderWithProviders } from '@/test/render';

import { BizReviews } from './BizReviews';

test('the owner reads every review and posts a public reply', async () => {
  await renderInBusiness(<BizGate><BizReviews /></BizGate>);
  expect(await screen.findByText('تجربة رائعة، شكرًا لكم.')).toBeTruthy();
  const [field] = screen.getAllByLabelText(ar.reviews.replyPlaceholder);
  await fireEvent.changeText(field, 'شكرًا لك، ننتظرك');
  await fireEvent.press(screen.getAllByRole('button', { name: ar.reviews.replySend })[0]);
  expect(await screen.findByText('شكرًا لك، ننتظرك')).toBeTruthy();
  await waitFor(() => expect(screen.getAllByText(ar.reviews.reply).length).toBeGreaterThan(0));
});

test('an owner with many reviews reaches older ones with "show more"', async () => {
  const { backend, businessId } = await demoOwner();
  const row = (n: number) => ({ id: `r${n}`, rating: 5, body: `رأي ${n}`, author: 'سارة', serviceNameAr: '', serviceNameEn: '', createdAt: '2026-11-20T10:00:00.000Z',
    reply: null, repliedAt: null, hidden: false });
  jest.spyOn(backend.biz, 'reviews').mockImplementation(async (_id, offset = 0) => (offset === 0 ? Array.from({ length: 50 }, (_, i) => row(i)) : [row(99)]));
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  await renderWithProviders(<BizGate><BizReviews /></BizGate>, { backend });
  await screen.findByText('رأي 0');
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.more }));
  expect(await screen.findByText('رأي 99')).toBeTruthy();
});

test('a review with a reply starts the field with it and offers "update", off until the text changes; clearing it disables the button', async () => {
  const { backend, businessId } = await demoOwner();
  const row = (id: string, reply: string | null) => ({ id, rating: 5, body: `رأي ${id}`, author: 'سارة', serviceNameAr: '', serviceNameEn: '', createdAt: '2026-11-20T10:00:00.000Z',
    reply, repliedAt: reply ? '2026-11-21T10:00:00.000Z' : null, hidden: false });
  jest.spyOn(backend.biz, 'reviews').mockResolvedValue([row('a', 'شكرًا')]);
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  await renderWithProviders(<BizGate><BizReviews /></BizGate>, { backend });
  const field = await screen.findByLabelText(ar.reviews.replyPlaceholder);
  expect(field.props.value).toBe('شكرًا');
  const update = screen.getByRole('button', { name: ar.reviews.replyUpdate });
  expect(update.props.accessibilityState?.disabled).toBe(true); // Plan 28: nothing to update yet
  expect(screen.queryByRole('button', { name: ar.reviews.replySend })).toBeNull();
  await fireEvent.changeText(field, 'شكرًا لك');
  expect(screen.getByRole('button', { name: ar.reviews.replyUpdate }).props.accessibilityState?.disabled).toBeFalsy();
  await fireEvent.changeText(field, '  ');
  expect(screen.getByRole('button', { name: ar.reviews.replyUpdate }).props.accessibilityState?.disabled).toBe(true);
});

test('a review without a reply starts empty and offers "post"', async () => {
  const { backend, businessId } = await demoOwner();
  jest.spyOn(backend.biz, 'reviews').mockResolvedValue([{ id: 'b', rating: 4, body: 'جيد', author: 'سارة', serviceNameAr: '', serviceNameEn: '', createdAt: '2026-11-20T10:00:00.000Z',
    reply: null, repliedAt: null, hidden: false }]);
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  await renderWithProviders(<BizGate><BizReviews /></BizGate>, { backend });
  const field = await screen.findByLabelText(ar.reviews.replyPlaceholder);
  expect(field.props.value).toBe('');
  expect(screen.getByRole('button', { name: ar.reviews.replySend })).toBeTruthy();
});

const reviewRow = (id: string, reply: string | null) => ({ id, rating: 5, body: `رأي ${id}`, author: 'سارة', serviceNameAr: '', serviceNameEn: '', createdAt: '2026-11-20T10:00:00.000Z',
  reply, repliedAt: reply ? '2026-11-21T10:00:00.000Z' : null, hidden: false });

/** A backend whose review list reflects replies saved through replyToReview, like the real one after the refetch. */
async function savingOwner(initial: string | null) {
  const { backend, businessId } = await demoOwner();
  let reply = initial;
  jest.spyOn(backend.biz, 'reviews').mockImplementation(async () => [reviewRow('c', reply)]);
  const save = jest.spyOn(backend.biz, 'replyToReview').mockImplementation(async (_id, r) => { reply = r; });
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  const { queryClient } = await renderWithProviders(<BizGate><BizReviews /></BizGate>, { backend });
  return { save, queryClient, setReply: (r: string | null) => { reply = r; } };
}

test('after saving an edited reply the field keeps the saved text, after the refetch too', async () => {
  const { save } = await savingOwner('شكرًا');
  const field = await screen.findByLabelText(ar.reviews.replyPlaceholder);
  await fireEvent.changeText(field, 'شكرًا جزيلًا');
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.replyUpdate }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('c', 'شكرًا جزيلًا'));
  await waitFor(() => expect(screen.getAllByText('شكرًا جزيلًا').length).toBe(1));
  expect(screen.getByLabelText(ar.reviews.replyPlaceholder).props.value).toBe('شكرًا جزيلًا');
});

test('a first post: the field keeps the reply and the button turns to "update"', async () => {
  const { save } = await savingOwner(null);
  const field = await screen.findByLabelText(ar.reviews.replyPlaceholder);
  await fireEvent.changeText(field, 'أهلًا بك');
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.replySend }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('c', 'أهلًا بك'));
  expect(await screen.findByRole('button', { name: ar.reviews.replyUpdate })).toBeTruthy();
  expect(screen.getByLabelText(ar.reviews.replyPlaceholder).props.value).toBe('أهلًا بك');
  // Plan 28: the saved reply is unchanged, so "update" waits for an edit.
  expect(screen.getByRole('button', { name: ar.reviews.replyUpdate }).props.accessibilityState?.disabled).toBe(true);
  await fireEvent.changeText(screen.getByLabelText(ar.reviews.replyPlaceholder), 'أهلًا بك دائمًا');
  expect(screen.getByRole('button', { name: ar.reviews.replyUpdate }).props.accessibilityState?.disabled).toBeFalsy();
});

test('a reply that changes while the field is untouched shows in the field', async () => {
  const { setReply, queryClient } = await savingOwner('الأول');
  expect((await screen.findByLabelText(ar.reviews.replyPlaceholder)).props.value).toBe('الأول');
  setReply('من جهاز آخر');
  await act(async () => { await queryClient.invalidateQueries(); });
  await waitFor(() => expect(screen.getByLabelText(ar.reviews.replyPlaceholder).props.value).toBe('من جهاز آخر'));
});

test('the field is locked while a save is in flight', async () => {
  const { save } = await savingOwner('شكرًا');
  let release: () => void = () => {};
  save.mockImplementation(() => new Promise<void>((resolve) => { release = resolve; }));
  const field = await screen.findByLabelText(ar.reviews.replyPlaceholder);
  await fireEvent.changeText(field, 'نص جديد');
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.replyUpdate }));
  await waitFor(() => expect(screen.getByLabelText(ar.reviews.replyPlaceholder).props.editable).toBe(false));
  await act(async () => { release(); });
  await waitFor(() => expect(screen.getByLabelText(ar.reviews.replyPlaceholder).props.editable).not.toBe(false));
});

test('an edit in progress survives a reply changed elsewhere', async () => {
  const { setReply, queryClient } = await savingOwner('الأول');
  const field = await screen.findByLabelText(ar.reviews.replyPlaceholder);
  await fireEvent.changeText(field, 'مسودتي');
  setReply('من جهاز آخر');
  await act(async () => { await queryClient.invalidateQueries(); });
  expect(screen.getByLabelText(ar.reviews.replyPlaceholder).props.value).toBe('مسودتي');
});

test('an unchanged reply keeps "update" off, whitespace alone is no change, and a save turns it off again (Plan 28)', async () => {
  const { save } = await savingOwner('شكرًا');
  const field = await screen.findByLabelText(ar.reviews.replyPlaceholder);
  const off = () => screen.getByRole('button', { name: ar.reviews.replyUpdate }).props.accessibilityState?.disabled;
  expect(off()).toBe(true);
  await fireEvent.changeText(field, '  شكرًا\n');
  expect(off()).toBe(true);
  await fireEvent.changeText(field, 'شكرًا لك');
  expect(off()).toBeFalsy();
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.replyUpdate }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('c', 'شكرًا لك'));
  await waitFor(() => expect(off()).toBe(true));
  expect(save).toHaveBeenCalledTimes(1);
});
