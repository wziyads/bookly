import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, View } from 'react-native';

import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { localDigits } from '@/lib/digits';
import { useBackend } from '@/state/BackendProvider';
import { bqk, useBizAction } from '@/state/bizQueries';
import { usePhotoUrls } from '@/state/queries';
import { Banner } from '@/theme/Banner';
import { radius, space, useTheme } from '@/theme/tokens';
import { Button, ErrorState, ErrorText, Loading, Screen, Txt } from '@/theme/ui';
import { useQuery } from '@tanstack/react-query';

import { useBiz } from '../BizGate';
import { pickImage } from './pickImage';

const MAX = 6;

/** Up to six photos of the business, shown to customers on its page. */
export function Photos() {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const backend = useBackend();
  const { business } = useBiz();
  const photos = useQuery({ queryKey: [...bqk.all(business.id), 'photos'], queryFn: () => backend.biz.listPhotos(business.id) });
  const urls = usePhotoUrls((photos.data ?? []).map((p) => p.path));
  const add = useBizAction(business.id, (uri: string) => backend.biz.addPhoto(business.id, uri));
  const remove = useBizAction(business.id, (id: string) => backend.biz.deletePhoto(id));
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/manage'));

  if (photos.isPending) return <Loading />;
  if (photos.isLoadingError) return <ErrorState code="unknown" onRetry={() => void photos.refetch()} />;
  const list = photos.data;

  const addOne = async () => {
    setError(null);
    setPicking(true);
    try {
      const uri = await pickImage().catch(() => { throw new Error('pick'); });
      if (uri) await add.mutateAsync(uri);
    } catch (e) {
      setError(e instanceof Error && e.message === 'pick' ? t('bizPhotos.pickFailed') : errorText(e));
    } finally {
      setPicking(false);
    }
  };

  return (
    <Screen scroll>
      <Button label={t('bizCal.back')} variant="secondary" onPress={back} />
      <Banner title={t('bizPhotos.title')} />
      <Txt muted>{t('bizPhotos.hint')}</Txt>
      <Txt>{t('bizPhotos.count', { count: localDigits(String(list.length), lang) })}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        {list.map((p) => (
          <View key={p.id} style={{ gap: space.xs, width: 150 }}>
            {urls.data?.[p.path] ? (
              <Image testID="business-photo" accessibilityIgnoresInvertColors source={{ uri: urls.data[p.path] }} style={{ width: 150, height: 110, borderRadius: radius.md }} />
            ) : (
              <View testID="business-photo" style={{ width: 150, height: 110, borderRadius: radius.md, backgroundColor: colors.border }} />
            )}
            <Button label={t('bizPhotos.remove')} variant="secondary" disabled={remove.isPending} onPress={() => { setError(null); remove.mutateAsync(p.id).catch((e) => setError(errorText(e))); }} />
          </View>
        ))}
      </View>
      {error ? <ErrorText text={error} /> : null}
      <Button label={t('bizPhotos.add')} loading={picking || add.isPending} disabled={list.length >= MAX} onPress={() => void addOne()} />
    </Screen>
  );
}
