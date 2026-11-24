// Reanimated adds this matcher in its Jest setup (jest.setupAfterEnv.js). Its own declaration ships only with its
// native typings, which TypeScript does not pick up here, so the signature is repeated.
declare global {
  namespace jest {
    interface Matchers<R> {
      toHaveAnimatedStyle(style: Record<string, unknown> | Record<string, unknown>[], config?: { shouldMatchAllProps?: boolean }): R;
    }
  }
}

export {};
