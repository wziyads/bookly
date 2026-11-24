import { useRouter } from 'expo-router';
import { useState } from 'react';

import { currentLang, t } from '@/i18n';
import { addDays, riyadhDay } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { formatSar } from '@/lib/money';
import { errorText } from '@/i18n/errorText';
import { localName } from '@/lib/names';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useBizBookings, useBizSettings, useBizStaff } from '@/state/bizQueries';
import { useClock } from '@/state/clock';
import { useMode } from '@/state/mode';
import { Banner } from '@/theme/Banner';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { useTheme } from '@/theme/tokens';
import { Toggle } from '@/theme/Toggle';
import { Button, Card, Screen, Txt } from '@/theme/ui';

import { useBiz } from './BizGate';
import { income } from './calendar/income';
import { riyadhMidnight } from './calendar/range';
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
  const lang = currentLang();
  const today = riyadhDay(useClock()());
  const monthStart = `${today.slice(0, 8)}01`;
  // From the 1st to the end of today: at most 31 days, within the server's limit. Owners only.
  const month = useBizBookings(business.id, isOwner ? { from: riyadhMidnight(monthStart), to: riyadhMidnight(addDays(today, 1)) } : null);
  const sum = income(month.data ?? []);
  // A linked team member decides whether customers see their face (spec 7.2).
  const staffRows = useBizStaff(business.id);
  const settings = useBizSettings(business.id);
  const me = !isOwner ? staffRows.data?.find((m) => m.id === business.staffId) : undefined;
  const photo = useBizAction(business.id, (visible: boolean) => backend.biz.setMyPhotoVisible(business.staffId as string, visible));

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
      <Banner title={t('biz.tabs.more')} />
      <StatusBanner status={business.status} note={business.statusNote} businessId={business.id} isOwner={isOwner} />
      <Card>
        <Txt variant="heading">{localName(business.nameAr, business.nameEn, lang)}</Txt>
        <Txt muted>{isOwner ? t('biz.roleOwner') : t('biz.roleStaff')}</Txt>
        {isOwner && month.data ? (
          <Txt>{t('bizClients.monthIncome', { count: localDigits(String(sum.completed), lang), total: formatSar(sum.total, lang) })}</Txt>
        ) : null}
      </Card>
      {me ? (
        <Toggle
          label={t('bizInvite.myPhoto')}
          value={me.showPhoto}
          disabled={photo.isPending}
          onChange={(v) => { setError(null); photo.mutateAsync(v).catch((e) => setError(errorText(e))); }}
          hint={settings.data?.hideStaffPhotos ? t('bizInvite.myPhotoHidden') : undefined}
        />
      ) : null}
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
      <Button label={t('reviews.title')} variant="secondary" onPress={() => router.push('/biz/reviews')} />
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
