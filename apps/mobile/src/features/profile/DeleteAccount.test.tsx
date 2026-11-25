import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { getDraft, setDraft } from '@/state/draft';
import { memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { Profile } from './Profile';

const newBackend = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });

test('deleting the account asks first, then signs the person out', async () => {
  const backend = newBackend();
  const spy = jest.spyOn(backend, 'deleteAccount');
  await renderWithProviders(<Profile />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.profile.deleteAccount }));
  expect(screen.getByText(ar.profile.deleteBody)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.profile.deleteConfirm }));
  await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
  expect(await screen.findByText(ar.profile.signInPrompt)).toBeTruthy();
});

test('an owner is told why, and stays signed in', async () => {
  const backend = newBackend();
  jest.spyOn(backend, 'deleteAccount').mockRejectedValue(new AppError('owns_business'));
  await renderWithProviders(<Profile />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.profile.deleteAccount }));
  await fireEvent.press(screen.getByRole('button', { name: ar.profile.deleteConfirm }));
  expect(await screen.findByText(ar.errors.owns_business)).toBeTruthy();
  expect(screen.getByRole('button', { name: ar.profile.deleteAccount })).toBeTruthy();
});

test('a successful deletion clears the saved drafts', async () => {
  const backend = newBackend();
  setDraft('svc', { notes: 'ملاحظة' });
  await renderWithProviders(<Profile />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.profile.deleteAccount }));
  await fireEvent.press(screen.getByRole('button', { name: ar.profile.deleteConfirm }));
  expect(await screen.findByText(ar.profile.signInPrompt)).toBeTruthy();
  expect(getDraft('svc').notes).toBe('');
});

test('a failed deletion keeps the saved drafts', async () => {
  const backend = newBackend();
  jest.spyOn(backend, 'deleteAccount').mockRejectedValue(new AppError('owns_business'));
  setDraft('svc', { notes: 'ملاحظة' });
  await renderWithProviders(<Profile />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.profile.deleteAccount }));
  await fireEvent.press(screen.getByRole('button', { name: ar.profile.deleteConfirm }));
  expect(await screen.findByText(ar.errors.owns_business)).toBeTruthy();
  expect(getDraft('svc').notes).toBe('ملاحظة');
});
