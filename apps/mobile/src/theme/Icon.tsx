import Ionicons from '@react-native-vector-icons/ionicons';
import { I18nManager, type ColorValue } from 'react-native';

import { useTheme } from './tokens';

// The one place that maps our icon names to glyphs (Ionicons via @react-native-vector-icons).
// Expo Go supplies the font and asset loader modules; the package's JS and its font file are served by Metro.
const glyphs = {
  home: 'home',
  calendar: 'calendar',
  person: 'person',
  search: 'search',
  filter: 'options',
  'chevron-forward': 'chevron-forward',
  check: 'checkmark',
  close: 'close',
  call: 'call',
  map: 'map',
  time: 'time',
  alert: 'alert-circle',
} as const;

export type IconName = keyof typeof glyphs;
export const iconNames = Object.keys(glyphs) as IconName[];

/** The glyph for a name; the forward chevron flips to point left in right-to-left layouts. */
export function glyphFor(name: IconName, rtl: boolean): string {
  return name === 'chevron-forward' && rtl ? 'chevron-back' : glyphs[name];
}

export function Icon({ name, size = 22, color }: { name: IconName; size?: number; color?: ColorValue }) {
  const { colors } = useTheme();
  return (
    <Ionicons
      name={glyphFor(name, I18nManager.isRTL) as never}
      size={size}
      color={color ?? colors.text}
      accessibilityElementsHidden
      importantForAccessibility="no"
    />
  );
}
