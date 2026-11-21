import { useState } from 'react';

import { t } from '@/i18n';
import { useAuth } from '@/state/AuthProvider';
import { Button, ErrorState, Screen } from '@/theme/ui';

/** Shown to a signed-in customer whose profile could not be loaded: retry, or sign out. */
export function ProfileLoadFailed() {
  const { profileError, refreshProfile, signOut } = useAuth();
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    setRetrying(true);
    try {
      await refreshProfile();
    } finally {
      setRetrying(false);
    }
  };
  return (
    <Screen>
      <ErrorState code={profileError ?? 'unknown'} />
      <Button label={t('common.retry')} onPress={() => void retry()} loading={retrying} />
      <Button label={t('auth.signOut')} onPress={() => void signOut()} variant="secondary" />
    </Screen>
  );
}
