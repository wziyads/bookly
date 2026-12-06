import { useState } from 'react';
import { View } from 'react-native';

import type { ClientPackage } from '@/data/bizTypes';
import { useBiz } from '@/features/biz/BizGate';
import { countText } from '@/i18n/count';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { addMonths, dualDate, riyadhDay } from '@/lib/dates';
import { localDigits, toLatinDigits } from '@/lib/digits';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useBizPackages, useBizServices } from '@/state/bizQueries';
import { useClock } from '@/state/clock';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, Chip, ErrorText, Field, Txt } from '@/theme/ui';

/** Calendar months from today in Riyadh (31 January + 1 month is the last day of February). */
const EXPIRY: { key: 'expiryNone' | 'expiry1' | 'expiry3' | 'expiry6'; months: number | null }[] = [
  { key: 'expiryNone', months: null }, { key: 'expiry1', months: 1 }, { key: 'expiry3', months: 3 }, { key: 'expiry6', months: 6 },
];

/** "٣ جلسات متبقية من ٤". */
export function sessionsLeftText(left: number, total: number): string {
  return t('packages.leftOf', { left: countText('packages.left', left), total: localDigits(String(total), currentLang()) });
}

/**
 * One package: ended by the owner («أُنهيت») or past its expiry day in Riyadh («انتهت صلاحيتها»); "end" only for a
 * package still in use (open, sessions left, not expired). A failed end keeps the dialog open with the reason.
 */
function PackageCard({ p, canClose }: { p: ClientPackage; canClose: boolean }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const backend = useBackend();
  const { business } = useBiz();
  const today = riyadhDay(useClock()());
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = useBizAction(business.id, (id: string) => backend.biz.closePackage(id));
  const expired = !p.closed && p.expiresOn !== null && p.expiresOn < today;
  const inUse = !p.closed && !expired && p.sessionsLeft > 0;
  const end = async () => {
    setError(null);
    try {
      await close.mutateAsync(p.id);
      setConfirm(false);
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Card>
      <Txt variant="heading">{localName(p.serviceNameAr, p.serviceNameEn, lang)}</Txt>
      {p.closed ? <Txt variant="small" color={colors.accent}>{t('packages.closed')}</Txt> : null}
      {expired ? <Txt variant="small" color={colors.accent}>{t('packages.expired')}</Txt> : null}
      <Txt>{sessionsLeftText(p.sessionsLeft, p.sessionsTotal)}</Txt>
      {p.expiresOn ? <Txt variant="small" muted>{t('packages.expires', { date: dualDate(p.expiresOn, lang, hijriFirst) })}</Txt> : null}
      {p.note ? <Txt variant="small" muted>{p.note}</Txt> : null}
      {canClose && inUse ? <Button label={t('packages.close')} variant="secondary" onPress={() => { setError(null); setConfirm(true); }} /> : null}
      <ConfirmDialog
        visible={confirm}
        title={t('packages.closeTitle')}
        confirmLabel={t('packages.closeConfirm')}
        cancelLabel={t('packages.closeKeep')}
        destructive
        loading={close.isPending}
        onConfirm={() => void end()}
        onCancel={() => { setConfirm(false); setError(null); }}>
        <Txt>{t('packages.closeBody')}</Txt>
        {error ? <ErrorText text={error} /> : null}
      </ConfirmDialog>
    </Card>
  );
}

function AddPackage({ phone, name, onDone }: { phone: string; name: string; onDone: () => void }) {
  const lang = currentLang();
  const backend = useBackend();
  const { business } = useBiz();
  const today = riyadhDay(useClock()());
  const services = (useBizServices(business.id).data ?? []).filter((s) => s.active);
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [sessions, setSessions] = useState('');
  const [months, setMonths] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useBizAction(business.id, (input: Parameters<typeof backend.biz.savePackage>[1]) => backend.biz.savePackage(business.id, input));
  const submit = async () => {
    setError(null);
    const n = Number(toLatinDigits(sessions).trim());
    if (!serviceId || !Number.isInteger(n) || n < 1 || n > 50) { setError(t('errors.invalid')); return; }
    try {
      await save.mutateAsync({ phone, name, serviceId, sessions: n, expiresOn: months === null ? null : addMonths(today, months), note: note.trim() });
      onDone();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Card>
      <Txt variant="small" muted>{t('packages.service')}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {services.map((s) => (
          <Chip key={s.id} label={localName(s.nameAr, s.nameEn, lang)} selected={s.id === serviceId} onPress={() => setServiceId(s.id)} />
        ))}
      </View>
      <Field label={t('packages.sessionsLabel')} value={sessions} onChangeText={setSessions} keyboardType="number-pad" maxLength={2} />
      <Txt variant="small" muted>{t('packages.expiry')}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {EXPIRY.map((e) => <Chip key={e.key} label={t(`packages.${e.key}`)} selected={months === e.months} onPress={() => setMonths(e.months)} />)}
      </View>
      <Field label={t('packages.note')} value={note} onChangeText={setNote} maxLength={200} />
      {error ? <ErrorText text={error} /> : null}
      <Button label={t('packages.save')} loading={save.isPending} onPress={() => void submit()} />
    </Card>
  );
}

/** The client page's packages: sessions left, ending one, and recording a new one (owner; not in a closed business). */
export function PackagesSection({ phone, name }: { phone: string; name: string }) {
  const { business, isOwner } = useBiz();
  const packages = useBizPackages(business.id, phone);
  const [adding, setAdding] = useState(false);
  const canAdd = isOwner && business.status !== 'closed';
  return (
    <View style={{ gap: space.sm }}>
      <Txt variant="heading" heading>{t('packages.title')}</Txt>
      <Txt variant="small" muted>{t('packages.hint')}</Txt>
      {packages.data && packages.data.length === 0 ? <Txt muted>{t('packages.none')}</Txt> : null}
      {packages.data?.map((p) => <PackageCard key={p.id} p={p} canClose={isOwner} />)}
      {canAdd && !adding ? <Button label={t('packages.add')} variant="secondary" onPress={() => setAdding(true)} /> : null}
      {canAdd && adding ? <AddPackage phone={phone} name={name} onDone={() => setAdding(false)} /> : null}
    </View>
  );
}
