import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';
import { AppError } from '@/lib/errors';
import { getDraft, setDraft } from '@/state/draft';
import { demoOwner } from '@/test/biz';
import { memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { DeleteAccount } from './DeleteAccount';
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

// The text of an owner's refusal depends on whether the backend lets owners close a business (0066): the demo does.
const withoutClosing = (backend: ReturnType<typeof newBackend>) => {
  (backend as { capabilities: { enText: boolean; closeBusiness: boolean } }).capabilities = { enText: true, closeBusiness: false };
};

test('an owner is told to close the business first, and stays signed in', async () => {
  const backend = newBackend();
  jest.spyOn(backend, 'deleteAccount').mockRejectedValue(new AppError('owns_business'));
  await renderWithProviders(<Profile />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.profile.deleteAccount }));
  await fireEvent.press(screen.getByRole('button', { name: ar.profile.deleteConfirm }));
  expect(await screen.findByText(ar.profile.ownsBusinessClose)).toBeTruthy();
  expect(screen.queryByText(ar.errors.owns_business)).toBeNull();
  expect(screen.getByRole('button', { name: ar.profile.deleteAccount })).toBeTruthy();
});

test('the refusal shows above the button: the button is last on the screen, so text below it would be out of sight', async () => {
  const backend = newBackend();
  jest.spyOn(backend, 'deleteAccount').mockRejectedValue(new AppError('owns_business'));
  await renderWithProviders(<DeleteAccount />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.profile.deleteAccount }));
  await fireEvent.press(screen.getByRole('button', { name: ar.profile.deleteConfirm }));
  await screen.findByText(ar.profile.ownsBusinessClose);
  const page = JSON.stringify(screen.toJSON());
  expect(page.indexOf(ar.profile.ownsBusinessClose)).toBeLessThan(page.lastIndexOf(ar.profile.deleteAccount));
});

test('before 0066 is live, an owner gets today\'s text', async () => {
  const backend = newBackend();
  withoutClosing(backend);
  jest.spyOn(backend, 'deleteAccount').mockRejectedValue(new AppError('owns_business'));
  await renderWithProviders(<Profile />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.profile.deleteAccount }));
  expect(screen.getByText(ar.profile.deleteBody)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.profile.deleteConfirm }));
  expect(await screen.findByText(ar.errors.owns_business)).toBeTruthy();
  expect(screen.queryByText(ar.profile.ownsBusinessClose)).toBeNull();
});

test('the dialog says what stays of a closed business, to its owner only', async () => {
  const { backend, businessId } = await demoOwner();
  await renderWithProviders(<Profile />, { backend });
  await screen.findByRole('button', { name: ar.biz.open });
  await fireEvent.press(screen.getByRole('button', { name: ar.profile.deleteAccount }));
  expect(screen.getByText(ar.profile.deleteBody)).toBeTruthy();
  expect(screen.queryByText(ar.profile.deleteClosedNote)).toBeNull(); // still open: nothing to say yet
  await screen.unmount();
  await backend.biz.closeBusiness(businessId);
  await renderWithProviders(<Profile />, { backend });
  await screen.findByRole('button', { name: ar.biz.open });
  await fireEvent.press(screen.getByRole('button', { name: ar.profile.deleteAccount }));
  expect(screen.getByText(ar.profile.deleteClosedNote)).toBeTruthy();
});

test('in English the owner is told to close it first', async () => {
  const backend = newBackend();
  jest.spyOn(backend, 'deleteAccount').mockRejectedValue(new AppError('owns_business'));
  await renderWithProviders(<Profile />, { backend, signedIn: true, lang: 'en' });
  await fireEvent.press(await screen.findByRole('button', { name: en.profile.deleteAccount }));
  await fireEvent.press(screen.getByRole('button', { name: en.profile.deleteConfirm }));
  expect(await screen.findByText(en.profile.ownsBusinessClose)).toBeTruthy();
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
  expect(await screen.findByText(ar.profile.ownsBusinessClose)).toBeTruthy();
  expect(getDraft('svc').notes).toBe('ملاحظة');
});
