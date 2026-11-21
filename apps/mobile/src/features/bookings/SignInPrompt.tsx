import type { ReactNode } from 'react';

import { t } from '@/i18n';
import { useRequireAuth } from '@/state/useRequireAuth';
import { Button, EmptyState, Screen, Txt } from '@/theme/ui';

/** Shown to a customer who is signed out or still has to finish their profile; sign-in returns to `returnTo`. */
export function SignInPrompt({ returnTo, title, prompt = t('bookings.signInPrompt'), extra }: { returnTo: string; title: string; prompt?: string; extra?: ReactNode }) {
  const requireAuth = useRequireAuth();
  return (
    <Screen>
      <Txt variant="title" heading>{title}</Txt>
      <EmptyState title={prompt} />
      {extra}
      <Button label={t('bookings.signIn')} onPress={() => requireAuth(returnTo)} />
    </Screen>
  );
}
