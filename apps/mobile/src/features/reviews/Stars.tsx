import { I18nManager } from 'react-native';

import { t } from '@/i18n';
import { useTheme } from '@/theme/tokens';
import { Txt } from '@/theme/ui';

import { stars } from './format';

/**
 * A rating as five stars, filled from the side reading starts on. Stars have no direction of their own, so a line of only stars ran
 * left to right in Arabic, with the empty ones first. As in `Badge`, the mark sets the direction on Android and writingDirection on iOS.
 */
export function Stars({ rating }: { rating: number }) {
  const { colors } = useTheme();
  const rtl = I18nManager.isRTL;
  return (
    <Txt color={colors.gold} accessibilityLabel={t('reviews.starOf', { n: String(rating) })} style={{ writingDirection: rtl ? 'rtl' : 'ltr' }}>
      {`${rtl ? '‏' : '‎'}${stars(rating)}`}
    </Txt>
  );
}
