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
  'chevron-back': 'chevron-back',
  check: 'checkmark',
  close: 'close',
  call: 'call',
  map: 'map',
  time: 'time',
  alert: 'alert-circle',
  'check-circle': 'checkmark-circle',
  'close-circle': 'close-circle',
  hourglass: 'hourglass',
  'eye-off': 'eye-off',
  people: 'people',
  briefcase: 'briefcase',
  more: 'ellipsis-horizontal',
  add: 'add-circle',
  cut: 'cut',
  leaf: 'leaf',
  sparkles: 'sparkles',
  paw: 'paw',
  pin: 'location',
  medkit: 'medkit',
  pulse: 'pulse',
  bandage: 'bandage',
  venue: 'business',
} as const;

export type IconName = keyof typeof glyphs;
export const iconNames = Object.keys(glyphs) as IconName[];

/** The glyph for a name; the chevrons flip in right-to-left layouts so they follow the reading direction. */
export function glyphFor(name: IconName, rtl: boolean): string {
  if (rtl && name === 'chevron-forward') return 'chevron-back';
  if (rtl && name === 'chevron-back') return 'chevron-forward';
  return glyphs[name];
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
