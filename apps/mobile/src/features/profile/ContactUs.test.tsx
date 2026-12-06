import { fireEvent, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { CONTACT } from '@/lib/contact';
import { ar } from '@/i18n/ar';
import { renderWithProviders } from '@/test/render';

import { Profile } from './Profile';

jest.mock('@/lib/contact', () => ({ CONTACT: { email: '', whatsapp: '' } }));

afterEach(() => { CONTACT.email = ''; CONTACT.whatsapp = ''; });

test('with nothing set, Profile shows no contact button, signed in or not', async () => {
  await renderWithProviders(<Profile />, { signedIn: true });
  expect(screen.queryByRole('button', { name: ar.profile.contactEmail })).toBeNull();
  expect(screen.queryByRole('button', { name: ar.profile.contactWhatsapp })).toBeNull();
});

test('each value that is set gets its button, and it opens the right link', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  CONTACT.email = 'hello@example.test';
  CONTACT.whatsapp = '+966 50 000 0000';
  await renderWithProviders(<Profile />, { signedIn: true });
  await fireEvent.press(screen.getByRole('button', { name: ar.profile.contactEmail }));
  expect(open).toHaveBeenCalledWith('mailto:hello@example.test');
  await fireEvent.press(screen.getByRole('button', { name: ar.profile.contactWhatsapp }));
  expect(open).toHaveBeenCalledWith('https://wa.me/966500000000');
});

test('signed out, only the one that is set shows', async () => {
  CONTACT.email = 'hello@example.test';
  await renderWithProviders(<Profile />);
  expect(await screen.findByRole('button', { name: ar.profile.contactEmail })).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.profile.contactWhatsapp })).toBeNull();
});

test('when nothing can open the link, it says so', async () => {
  jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no mail app'));
  CONTACT.email = 'hello@example.test';
  await renderWithProviders(<Profile />, { signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.profile.contactEmail }));
  expect(await screen.findByText(ar.business.linkFailed)).toBeTruthy();
});
