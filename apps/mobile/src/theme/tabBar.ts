import { Platform, useWindowDimensions, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from './tokens';

/** React Navigation's bottom tab bar: 49 points above the phone's bottom inset, with 10-point names under the icons. */
const BAR = 49;
const NAME = 10;
/** A line of the names is about 1.8 times their size: Arabic letters reach well below the line. */
const LINE = 1.8;
/** Android's largest text setting. */
const ANDROID_MAX_SCALE = 2;

/**
 * The style of both tab bars. Android grows the tab names with the phone's text size, but React Navigation keeps the bar
 * 49 points tall, so in large text the names ran into the phone's gesture bar; there the bar grows with them. iOS keeps the
 * names one size (a long press shows them magnified), so its bar keeps React Navigation's height.
 */
export function useTabBarStyle(): ViewStyle {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const style: ViewStyle = { backgroundColor: colors.surface, borderTopColor: colors.border };
  const growth = Platform.OS === 'android' ? Math.min(fontScale, ANDROID_MAX_SCALE) - 1 : 0;
  return growth > 0 ? { ...style, height: BAR + Math.ceil(NAME * LINE * growth) + bottom } : style;
}
