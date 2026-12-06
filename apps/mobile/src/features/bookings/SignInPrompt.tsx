import type { ReactNode } from 'react';

import { t } from '@/i18n';
import { useRequireAuth } from '@/state/useRequireAuth';
import { Banner } from '@/theme/Banner';
import { Button, EmptyState, Screen } from '@/theme/ui';

/** Shown to a customer who is signed out or still has to finish their profile; sign-in returns to `returnTo`. */
export function SignInPrompt({ returnTo, title, prompt = t('bookings.signInPrompt'), extra }: { returnTo: string; title: string; prompt?: string; extra?: ReactNode }) {
  const requireAuth = useRequireAuth();
  return (
    <Screen scroll>
      <Banner title={title} />
      <EmptyState title={prompt} />
      {extra}
      <Button label={t('bookings.signIn')} onPress={() => requireAuth(returnTo)} />
    </Screen>
  );
}
