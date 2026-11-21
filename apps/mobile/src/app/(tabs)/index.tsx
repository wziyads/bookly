import { t } from '@/i18n';
import { Screen, Txt } from '@/theme/ui';

export default function Home() {
  return (
    <Screen>
      <Txt variant="title">{t('home.title')}</Txt>
    </Screen>
  );
}
