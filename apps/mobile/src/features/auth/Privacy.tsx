import { router } from 'expo-router';

import { t } from '@/i18n';
import { Button, Screen, Txt } from '@/theme/ui';

export function Privacy() {
  return (
    <Screen scroll>
      <Button label={t('auth.back')} variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <Txt variant="title" heading>{t('legal.privacyTitle')}</Txt>
      <Txt>{t('legal.privacyDraft')}</Txt>
    </Screen>
  );
}
