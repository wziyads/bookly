import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { StyleSheet } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import type { Backend } from '@/data/backend';
import type { ProfilePatch } from '@/data/types';
import { currentLang, setLanguage, type Lang } from '@/i18n';
import { AppProviders } from '@/state/AppProviders';
import { resetDraftsForTests } from '@/state/draft';
import { notifyManager, QueryClient } from '@tanstack/react-query';
import { act } from 'react';

import { mockRouter, resetRouterMock, setMockFocused, setMockParams } from './expoRouterMock';

export { mockRouter, setMockFocused, setMockParams };

// React Query tells components about late results from a timer. Wrapping that in act keeps a query that
// resolves after a test's last assertion (cities, categories) from logging "not wrapped in act".
// Outside a running test (the flag is off) there is nothing to wrap.
notifyManager.setNotifyFunction((callback) => {
  if ((globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT) act(callback);
  else callback();
});

export const TEST_NOW = '2026-11-22T06:00:00Z';
const READY_PROFILE: ProfilePatch = { fullName: 'تجربة', gender: 'male', consentedAt: '2026-11-01T00:00:00Z' };

export const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};

beforeEach(async () => {
  resetRouterMock();
  resetDraftsForTests();
  await AsyncStorage.clear();
});
afterEach(async () => {
  if (currentLang() !== 'ar') await setLanguage('ar');
});

/** A field that holds a name or a code: the keyboard neither autocorrects nor spell-checks it ("Rabies" stayed "Raves"). */
export function expectNoAutocorrect(field: { props: Record<string, unknown> }) {
  expect(field.props.autoCorrect).toBe(false);
  expect(field.props.spellCheck).toBe(false);
}

type Element = ReturnType<typeof screen.getByText>;
/** `el` is right above the button named `button`: the next thing on screen is that button, or holds it. */
export function expectRightAbove(el: Element, button: string) {
  const siblings = el.parent!.children;
  const next = siblings[siblings.indexOf(el) + 1];
  expect(typeof next).not.toBe('string');
  const box = next as Element;
  const target = screen.getByRole('button', { name: button });
  expect(box === target || within(box).queryAllByRole('button', { name: button }).includes(target)).toBe(true);
}

/** How strongly `el` shows on screen: its own opacity times every container's, so a locked control dims once, never twice. */
export function shownOpacity(el: Element): number {
  let shown = 1;
  for (let e: Element | null = el; e; e = e.parent) {
    const opacity = StyleSheet.flatten(e.props.style)?.opacity;
    if (typeof opacity === 'number') shown *= opacity;
  }
  return shown;
}

export interface RenderOptions { backend?: Backend; signedIn?: boolean; profile?: ProfilePatch; lang?: Lang; now?: () => Date }

/** Renders inside the app providers. With signedIn, the customer is signed in (and profiled) before first render. */
export async function renderWithProviders(ui: ReactElement, opts: RenderOptions = {}) {
  const backend = opts.backend ?? createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  if (opts.lang) await setLanguage(opts.lang);
  if (opts.signedIn) {
    await backend.verifyCode('+966500000001', '123456');
    await backend.updateProfile(opts.profile ?? READY_PROFILE);
  }
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } } });
  const result = await render(
    <AppProviders backend={backend} queryClient={queryClient} now={opts.now ?? (() => new Date(TEST_NOW))}>{ui}</AppProviders>,
  );
  return Object.assign(result, { backend, queryClient });
}
