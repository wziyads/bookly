import { t } from '@/i18n';
import { Screen, Txt } from '@/theme/ui';

export function Privacy() {
  return (
    <Screen scroll>
      <Txt variant="title">{t('legal.privacyTitle')}</Txt>
      <Txt>{t('legal.privacyDraft')}</Txt>
    </Screen>
  );
}
