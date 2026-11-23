import { t } from '@/i18n';
import { EmptyState, Screen, Txt } from '@/theme/ui';

import { useBiz } from './BizGate';
import { StatusBanner } from './StatusBanner';

/** A business tab whose screen arrives in a later task. */
export function BizPlaceholder({ title }: { title: string }) {
  const { business } = useBiz();
  return (
    <Screen>
      <Txt variant="title" heading>{title}</Txt>
      <StatusBanner status={business.status} />
      <EmptyState title={t('biz.placeholder')} />
    </Screen>
  );
}
