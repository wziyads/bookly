import { useIsFocused } from 'expo-router';
import { useEffect, useRef } from 'react';

import { currentLang, t } from '@/i18n';
import { joinList } from '@/lib/separator';
import { dualDate } from '@/lib/dates';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useMyPackages } from '@/state/queries';
import { Card, Txt } from '@/theme/ui';

import { sessionsLeftText } from './PackagesSection';

/**
 * Profile: the customer's open packages, when there are any. The Profile tab stays mounted, so the list is read again
 * each time the screen comes back into focus (a visit completed or a package recorded meanwhile).
 */
export function MyPackages() {
  const lang = currentLang();
  const { status, profile } = useAuth();
  const ready = status === 'ready';
  const packages = useMyPackages(ready);
  const { refetch } = packages;
  const focused = useIsFocused();
  const wasFocused = useRef(focused);
  useEffect(() => {
    if (focused && !wasFocused.current && ready) void refetch();
    wasFocused.current = focused;
  }, [focused, ready, refetch]);
  if (!packages.data?.length) return null;
  return (
    <Card>
      <Txt variant="heading">{t('packages.mine')}</Txt>
      {packages.data.map((p) => (
        <Card key={p.id}>
          <Txt>{joinList([localName(p.businessNameAr, p.businessNameEn, lang), localName(p.serviceNameAr, p.serviceNameEn, lang)], lang)}</Txt>
          <Txt>{sessionsLeftText(p.sessionsLeft, p.sessionsTotal)}</Txt>
          {p.expiresOn ? <Txt variant="small" muted>{t('packages.expires', { date: dualDate(p.expiresOn, lang, profile?.hijriFirst ?? true) })}</Txt> : null}
        </Card>
      ))}
    </Card>
  );
}
