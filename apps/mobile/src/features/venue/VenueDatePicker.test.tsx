import { fireEvent, screen } from '@testing-library/react-native';

import type { Lang } from '@/i18n';
import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';
import { renderWithProviders } from '@/test/render';

import { VenueDatePicker } from './VenueDatePicker';

// Today is 22 November 2026; two months on is January 2027, Rajab to Shaʻban 1448 (Intl's English spelling).
async function openJanuary(lang: Lang) {
  await renderWithProviders(<VenueDatePicker maxDaysAhead={120} day={null} onDay={() => {}} />, { lang });
  const next = (lang === 'en' ? en : ar).venue.nextMonth;
  await fireEvent.press(screen.getByRole('button', { name: next }));
  await fireEvent.press(screen.getByRole('button', { name: next }));
}

test('the month title names the Hijri months in plain English letters', async () => {
  await openJanuary('en');
  const title = screen.getByRole('header');
  expect(title.props.children).toBe('January 2027 · Rajab – Shaban 1448 AH');
  expect(title.props.children).not.toMatch(/[ʻʼ'‘’]/);
});

test('the Arabic month title uses «،» after the year, where «·» would look like a zero', async () => {
  await openJanuary('ar');
  expect(screen.getByRole('header').props.children).toBe('يناير ٢٠٢٧، رجب – شعبان ١٤٤٨ هـ');
});
