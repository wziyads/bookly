import { currentLang, t } from '@/i18n';
import { dualDate } from '@/lib/dates';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useMyPackages } from '@/state/queries';
import { Card, Txt } from '@/theme/ui';

import { sessionsLeftText } from './PackagesSection';

/** Profile: the customer's open packages, when there are any. */
export function MyPackages() {
  const lang = currentLang();
  const { status, profile } = useAuth();
  const packages = useMyPackages(status === 'ready');
  if (!packages.data?.length) return null;
  return (
    <Card>
      <Txt variant="heading">{t('packages.mine')}</Txt>
      {packages.data.map((p) => (
        <Card key={p.id}>
          <Txt>{`${localName(p.businessNameAr, p.businessNameEn, lang)} ${t('card.separator')} ${localName(p.serviceNameAr, p.serviceNameEn, lang)}`}</Txt>
          <Txt>{sessionsLeftText(p.sessionsLeft, p.sessionsTotal)}</Txt>
          {p.expiresOn ? <Txt variant="small" muted>{t('packages.expires', { date: dualDate(p.expiresOn, lang, profile?.hijriFirst ?? true) })}</Txt> : null}
        </Card>
      ))}
    </Card>
  );
}
