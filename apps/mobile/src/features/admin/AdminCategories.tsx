import { useRouter } from 'expo-router';
import { useState } from 'react';

import type { Category } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { localName } from '@/lib/names';
import { useAdminAction } from '@/state/adminQueries';
import { useBackend } from '@/state/BackendProvider';
import { useCategories } from '@/state/queries';
import { Banner } from '@/theme/Banner';
import { useTheme } from '@/theme/tokens';
import { Button, Card, ErrorState, Field, Loading, Screen, Txt } from '@/theme/ui';

function CategoryCard({ c }: { c: Category }) {
  const { colors } = useTheme();
  const backend = useBackend();
  const name = localName(c.nameAr, c.nameEn, currentLang()); // as saved, not as typed
  const [nameAr, setNameAr] = useState(c.nameAr);
  const [nameEn, setNameEn] = useState(c.nameEn);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const save = useAdminAction(() => backend.admin.saveCategory(c.slug, nameAr, nameEn));
  const submit = async () => {
    setMessage(null);
    try {
      await save.mutateAsync(undefined);
      setMessage({ ok: true, text: t('admin.cats.saved') });
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) });
    }
  };
  return (
    <Card>
      <Txt variant="heading" heading>{name}</Txt>
      <Field label={t('admin.city.nameAr')} accessibilityLabel={t('admin.cats.nameArOf', { name })} value={nameAr} onChangeText={setNameAr} noAutocorrect maxLength={60} />
      <Field label={t('admin.city.nameEn')} accessibilityLabel={t('admin.cats.nameEnOf', { name })} value={nameEn} onChangeText={setNameEn} noAutocorrect maxLength={60} />
      {message ? <Txt color={message.ok ? colors.primary : colors.danger}>{message.text}</Txt> : null}
      <Button label={t('admin.cats.save')} accessibilityLabel={t('admin.cats.saveNamed', { name })} variant="secondary" loading={save.isPending} onPress={() => void submit()} />
    </Card>
  );
}

/** Category names in both languages; the categories themselves are fixed. */
export function AdminCategories() {
  const router = useRouter();
  const categories = useCategories();
  const body = () => {
    if (categories.isPending) return <Loading />;
    if (categories.isLoadingError) return <ErrorState code={categories.error.code} onRetry={() => void categories.refetch()} />;
    return categories.data.map((c) => <CategoryCard key={c.slug} c={c} />);
  };
  return (
    <Screen scroll>
      <Button label={t('admin.back')} variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/admin'))} />
      <Banner title={t('admin.categories')} subtitle={t('admin.cats.hint')} />
      {body()}
    </Screen>
  );
}
