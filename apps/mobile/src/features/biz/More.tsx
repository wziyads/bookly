import { useRouter } from 'expo-router';
import { useState } from 'react';

import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { localName } from '@/lib/names';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction } from '@/state/bizQueries';
import { useMode } from '@/state/mode';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { useTheme } from '@/theme/tokens';
import { Button, Card, Screen, Txt } from '@/theme/ui';

import { useBiz } from './BizGate';
import { StatusBanner } from './StatusBanner';

export function More() {
  const { colors } = useTheme();
  const router = useRouter();
  const backend = useBackend();
  const { business, isOwner } = useBiz();
  const { leaveBusiness } = useMode();
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leave = useBizAction(business.id, (staffId: string) => backend.biz.leaveStaff(staffId));

  const toCustomer = async () => {
    await leaveBusiness();
    router.replace('/');
  };

  const doLeave = async () => {
    setError(null);
    try {
      await leave.mutateAsync(business.staffId as string);
      setConfirmLeave(false);
      await toCustomer();
    } catch (e) {
      setConfirmLeave(false);
      setError(errorText(e));
    }
  };

  return (
    <Screen scroll>
      <Txt variant="title" heading>{t('biz.tabs.more')}</Txt>
      <StatusBanner status={business.status} />
      <Card>
        <Txt variant="heading">{localName(business.nameAr, business.nameEn, currentLang())}</Txt>
        <Txt muted>{isOwner ? t('biz.roleOwner') : t('biz.roleStaff')}</Txt>
      </Card>
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
      <Button label={t('biz.toCustomer')} variant="secondary" onPress={() => void toCustomer()} />
      {!isOwner && business.staffId ? (
        <Button label={t('biz.leave')} variant="secondary" onPress={() => setConfirmLeave(true)} />
      ) : null}
      <ConfirmDialog
        visible={confirmLeave}
        title={t('biz.leaveTitle')}
        confirmLabel={t('biz.leaveConfirm')}
        cancelLabel={t('biz.leaveKeep')}
        destructive
        loading={leave.isPending}
        onConfirm={() => void doLeave()}
        onCancel={() => setConfirmLeave(false)}>
        <Txt>{t('biz.leaveBody')}</Txt>
      </ConfirmDialog>
    </Screen>
  );
}
