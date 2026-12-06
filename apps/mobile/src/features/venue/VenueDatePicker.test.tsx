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
  expect(screen.getByRole('header', { name: 'January 2027 · Rajab – Shaban 1448 AH' })).toBeTruthy();
  // A line for each calendar.
  expect(screen.getByText('January 2027')).toBeTruthy();
  expect(screen.getByText('Rajab – Shaban 1448 AH')).toBeTruthy();
});

test('the Arabic month title has a line for each calendar, and is read as one with «،»', async () => {
  await openJanuary('ar');
  expect(screen.getByRole('header', { name: 'يناير ٢٠٢٧، رجب – شعبان ١٤٤٨ هـ' })).toBeTruthy();
  expect(screen.getByText('يناير ٢٠٢٧')).toBeTruthy();
  expect(screen.getByText('رجب – شعبان ١٤٤٨ هـ')).toBeTruthy();
});
