import { useState } from 'react';
import { View } from 'react-native';

import type { VenuePriceLine } from '@/data/types';
import { t } from '@/i18n';
import { space, useTheme } from '@/theme/tokens';
import { Button, Txt } from '@/theme/ui';

import { lineLabel, sar } from './venueText';

/** A venue's terms: closed by default, the full text one tap away (it can be long). */
export function TermsText({ body, initiallyOpen = false }: { body: string; initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <View style={{ gap: space.sm }}>
      {open ? <Txt selectable>{body}</Txt> : null}
      <Button label={t(open ? 'venue.hideTerms' : 'venue.showTerms')} variant="secondary" onPress={() => setOpen((o) => !o)} />
    </View>
  );
}

/** The price line by line, then the total with the VAT label. */
export function PriceLines({ lines, total }: { lines: VenuePriceLine[]; total: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <Txt variant="small" muted>{t('venue.summary.lines')}</Txt>
      {lines.map((l) => (
        <View key={l.type === 'section' ? `s-${l.sectionId}` : `a-${l.addonId}`} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
          <Txt style={{ flex: 1, minWidth: '45%' }} muted>{lineLabel(l)}</Txt>
          <Txt>{sar(l.amount)}</Txt>
        </View>
      ))}
      <View style={{ paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.border, gap: space.xs }}>
        <Txt variant="small" muted>{t('venue.summary.total')}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: space.sm }}>
          <Txt variant="title" color={colors.primary}>{sar(total)}</Txt>
          <Txt variant="small" muted>{t('booking.vat')}</Txt>
        </View>
      </View>
    </View>
  );
}

/** A labelled fact: the label small and muted, the value under it. */
export function Fact({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Txt variant="small" muted>{label}</Txt>
      <Txt color={color}>{value}</Txt>
    </View>
  );
}
