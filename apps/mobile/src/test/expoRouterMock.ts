// Stand-in for expo-router in tests, so screens render outside a navigator. Registered in jest.setup.js.
import { cloneElement, createElement, isValidElement, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { Pressable, Text } from 'react-native';

export const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };

let params: Record<string, string> = {};
export const setMockParams = (p: Record<string, string>) => { params = p; };

// The screen is focused unless a test says otherwise (another tab in front); screens re-render when it changes.
let focused = true;
const focusListeners = new Set<() => void>();
export const setMockFocused = (f: boolean) => { focused = f; focusListeners.forEach((l) => l()); };
const subscribeFocus = (l: () => void) => { focusListeners.add(l); return () => { focusListeners.delete(l); }; };

export const resetRouterMock = () => {
  focused = true;
  mockRouter.push.mockReset();
  mockRouter.replace.mockReset();
  mockRouter.back.mockReset();
  mockRouter.canGoBack.mockReset();
  mockRouter.canGoBack.mockReturnValue(true);
  params = {};
};

export const router = mockRouter;
export const useRouter = () => mockRouter;
export const useLocalSearchParams = () => params;

const hrefOf = (href: unknown): string =>
  typeof href === 'string' ? href : String((href as { pathname?: string })?.pathname ?? '');

export function Link({ href, asChild, children }: { href: unknown; asChild?: boolean; children?: ReactNode }) {
  if (asChild && isValidElement(children)) {
    return cloneElement(children as ReactElement<{ onPress?: () => void }>, { onPress: () => mockRouter.push(href) });
  }
  return createElement(
    Pressable,
    { accessibilityRole: 'link', onPress: () => mockRouter.push(href) },
    typeof children === 'string' ? createElement(Text, null, children) : children,
  );
}

export function Redirect({ href }: { href: unknown }) {
  mockRouter.replace(hrefOf(href));
  return null;
}
export const useIsFocused = () => useSyncExternalStore(subscribeFocus, () => focused, () => focused);
