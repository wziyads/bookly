import { useColorScheme } from 'react-native';

const light = {
  bg: '#FAF7F2',
  surface: '#FFFFFF',
  text: '#1C1B19',
  muted: '#6B665C',
  primary: '#0F6B5C',
  onPrimary: '#FFFFFF',
  accent: '#B8742A',
  danger: '#B3261E',
  border: '#E4DDD0',
  /** Behind a dialog. */
  scrim: 'rgba(0, 0, 0, 0.5)',
};

const dark: typeof light = {
  bg: '#14130F',
  surface: '#1E1C17',
  text: '#F3EFE7',
  muted: '#A39D90',
  primary: '#4FB5A2',
  onPrimary: '#08231D',
  accent: '#E0A45C',
  danger: '#F2B8B5',
  border: '#35322A',
  scrim: 'rgba(0, 0, 0, 0.6)',
};

export const colors = { light, dark };
export type Colors = typeof light;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 20 } as const;
/** Smallest allowed size for anything tappable. */
export const minTouch = 44;

/** Font family names registered by the root layout (IBM Plex Sans Arabic). */
export const fonts = {
  regular: 'IBMPlexSansArabic_400Regular',
  semibold: 'IBMPlexSansArabic_600SemiBold',
  bold: 'IBMPlexSansArabic_700Bold',
} as const;

// Custom fonts ignore fontWeight on native, so each weight names its own family.
export const type = {
  title: { fontSize: 24, lineHeight: 34, fontFamily: fonts.bold },
  heading: { fontSize: 18, lineHeight: 26, fontFamily: fonts.semibold },
  body: { fontSize: 16, lineHeight: 24, fontFamily: fonts.regular },
  small: { fontSize: 13, lineHeight: 18, fontFamily: fonts.regular },
} as const;
export type TypeName = keyof typeof type;

export function useTheme(): { colors: Colors; isDark: boolean } {
  const isDark = useColorScheme() === 'dark';
  return { colors: isDark ? colors.dark : colors.light, isDark };
}
