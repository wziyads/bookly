import { t } from '@/i18n';
import { Screen, Txt } from '@/theme/ui';

/** Placeholder: the profile screen arrives with a later task. */
export function ProfileTab() {
  return (
    <Screen>
      <Txt variant="title">{t('profile.title')}</Txt>
    </Screen>
  );
}
