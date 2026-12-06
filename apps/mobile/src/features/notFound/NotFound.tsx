import { router } from 'expo-router';

import { t } from '@/i18n';
import { Button, EmptyState, Screen } from '@/theme/ui';

/** For a link to a page the app does not have (an old notification, a mistyped address), instead of the router's own English page. */
export function NotFound() {
  return (
    <Screen>
      <EmptyState title={t('notFound.title')} hint={t('notFound.hint')} />
      <Button label={t('business.backHome')} onPress={() => router.replace('/')} />
    </Screen>
  );
}
