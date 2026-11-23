import { View } from 'react-native';

import type { Gender } from '@/data/types';
import { t } from '@/i18n';
import { space } from '@/theme/tokens';
import { Segmented, Txt } from '@/theme/ui';

type Section = { id: string; gender: Gender };
export const sectionLabel = (g: Gender) => (g === 'male' ? t('bizEd.sectionMen') : t('bizEd.sectionWomen'));

/** Section choice for a business serving both; fixed once the row is saved. Nothing for a one-section business. */
export function SectionPicker({ sections, value, onChange, fixed }: { sections: Section[]; value: string; onChange: (id: string) => void; fixed: boolean }) {
  if (sections.length < 2) return null;
  const current = sections.find((s) => s.id === value);
  return (
    <View style={{ gap: space.xs }}>
      <Txt variant="small" muted>{t('bizEd.section')}</Txt>
      {fixed ? (
        <>
          <Txt>{current ? sectionLabel(current.gender) : ''}</Txt>
          <Txt variant="small" muted>{t('bizEd.sectionFixed')}</Txt>
        </>
      ) : (
        <Segmented<string>
          label={t('bizEd.section')}
          options={sections.map((s) => ({ value: s.id, label: sectionLabel(s.gender) }))}
          value={value}
          onChange={onChange}
        />
      )}
    </View>
  );
}
