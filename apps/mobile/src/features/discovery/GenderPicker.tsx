import type { Gender } from '@/data/types';
import { t } from '@/i18n';
import { useBrowse } from '@/state/browse';
import { Segmented } from '@/theme/ui';

/** Men / women, bound to the saved browse choice; nothing is selected until one is chosen. */
export function GenderPicker({ tone = 'default' }: { tone?: 'default' | 'hero' }) {
  const { gender, setGender } = useBrowse();
  return (
    <Segmented<Gender | ''>
      tone={tone}
      options={[{ value: 'male', label: t('gender.men') }, { value: 'female', label: t('gender.women') }]}
      value={gender ?? ''}
      onChange={(g) => setGender(g === '' ? null : g)}
    />
  );
}
