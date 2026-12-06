import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { currentLang, t } from '@/i18n';
import { localName } from '@/lib/names';
import { joinList } from '@/lib/separator';
import { useAuth } from '@/state/AuthProvider';
import { useMyBusinesses } from '@/state/bizQueries';
import { useMode } from '@/state/mode';
import { space } from '@/theme/tokens';
import { Button, Card, Txt } from '@/theme/ui';

/** Profile's way into business mode: register a business, or open one the user owns or works at. */
export function BusinessEntry() {
  const router = useRouter();
  const { status } = useAuth();
  const { enterBusiness } = useMode();
  const mine = useMyBusinesses();
  if (status !== 'ready') return null;

  const open = async (id: string) => {
    await enterBusiness(id);
    router.replace('/calendar');
  };

  return (
    <Card>
      <Txt variant="heading">{t('biz.section')}</Txt>
      {mine.isError ? <Txt muted>{t('biz.loadFailed')}</Txt> : null}
      {mine.data?.map((b) => {
        const name = localName(b.nameAr, b.nameEn, currentLang());
        return (
          <View key={`${b.id}-${b.role}`} style={{ gap: space.xs }}>
            <Txt>{name}</Txt>
            <Txt variant="small" muted>
              {joinList([b.role === 'owner' ? t('biz.roleOwner') : t('biz.roleStaff'), ...(b.status === 'closed' ? [t('admin.tabs.closed')] : [])], currentLang())}
            </Txt>
            <Button
              label={mine.data.length === 1 ? t('biz.open') : t('biz.openNamed', { name })}
              onPress={() => void open(b.id)}
            />
          </View>
        );
      })}
      {/* A closed business is closed for good (0066): its owner may register another. */}
      {mine.data?.every((b) => b.status === 'closed') ? (
        <View style={{ gap: space.sm }}>
          <Txt muted>{t('biz.registerHint')}</Txt>
          <Button label={t('biz.register')} variant="secondary" onPress={() => router.push('/biz/register')} />
        </View>
      ) : null}
    </Card>
  );
}
