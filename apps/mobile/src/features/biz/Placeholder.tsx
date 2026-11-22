import { t } from '@/i18n';
import { Banner } from '@/theme/Banner';
import { EmptyState, Screen } from '@/theme/ui';

import { useBiz } from './BizGate';
import { StatusBanner } from './StatusBanner';

/** A business tab whose screen arrives in a later task. */
export function BizPlaceholder({ title }: { title: string }) {
  const { business } = useBiz();
  return (
    <Screen>
      <Banner title={title} />
      <StatusBanner status={business.status} />
      <EmptyState title={t('biz.placeholder')} />
    </Screen>
  );
}
