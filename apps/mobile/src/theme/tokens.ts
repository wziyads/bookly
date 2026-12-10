import { Platform, useColorScheme, useWindowDimensions } from 'react-native';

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
  /** The green header gradient, the gold accent on it, and text on it. */
  heroStart: '#0B4F44',
  heroEnd: '#0F6B5C',
  onHero: '#FFFFFF',
  gold: '#D4AF6A',
  onGold: '#0B3B33',
  /** Soft backgrounds for the category icon tiles. */
  tileBarber: '#E3F4EF',
  tileSpa: '#FBEEDC',
  tileEvent: '#FBE4EC',
  tilePet: '#E3ECFB',
  tileVenue: '#ECE6FB',
  /** Shadow color for raised cards. */
  shadow: '#3B2F1E',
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
  heroStart: '#0A2621',
  heroEnd: '#123F37',
  onHero: '#F3EFE7',
  gold: '#E0BD7A',
  onGold: '#14130F',
  tileBarber: '#16302B',
  tileSpa: '#33281A',
  tileEvent: '#35202A',
  tilePet: '#1C2638',
  tileVenue: '#262038',
  shadow: '#000000',
};

export const colors = { light, dark };
export type Colors = typeof light;

/** Each category's own color: `fg` for its icons and accents, `bg` its soft tint (the tile* colors), `from`/`to` its
 * gradient. White icons stay at 3:1 or more on both ends of every gradient; `fg` on `bg` is 4.5:1 or more. */
export type CategoryColors = { fg: string; bg: string; from: string; to: string };
export type CategoryKey = 'barber' | 'spa' | 'event' | 'pet' | 'venue';
const gradients: Record<CategoryKey, Pick<CategoryColors, 'from' | 'to'>> = {
  barber: { from: '#0B7A68', to: '#14A088' },
  spa: { from: '#B8621A', to: '#CC7A22' },
  event: { from: '#B0245E', to: '#DB4F82' },
  pet: { from: '#2457BC', to: '#4380E6' },
  venue: { from: '#5836B0', to: '#8364E0' },
};
export const categoryColors: Record<'light' | 'dark', Record<CategoryKey, CategoryColors>> = {
  light: {
    barber: { fg: '#0B7A68', bg: light.tileBarber, ...gradients.barber },
    spa: { fg: '#A35614', bg: light.tileSpa, ...gradients.spa },
    event: { fg: '#A3205A', bg: light.tileEvent, ...gradients.event },
    pet: { fg: '#2457BC', bg: light.tilePet, ...gradients.pet },
    venue: { fg: '#5836B0', bg: light.tileVenue, ...gradients.venue },
  },
  dark: {
    barber: { fg: '#5FD4BC', bg: dark.tileBarber, ...gradients.barber },
    spa: { fg: '#F0B060', bg: dark.tileSpa, ...gradients.spa },
    event: { fg: '#F07FA6', bg: dark.tileEvent, ...gradients.event },
    pet: { fg: '#7FA8F5', bg: dark.tilePet, ...gradients.pet },
    venue: { fg: '#A891F2', bg: dark.tileVenue, ...gradients.venue },
  },
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 14, lg: 20, xl: 24 } as const;
/** Smallest allowed size for anything tappable: Apple's 44 points, Android's 48 (Material, and Google Play's accessibility check). */
export const minTouch = Platform.OS === 'android' ? 48 : 44;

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

/**
 * How many times its size each text may grow with the phone's text size setting. React Native grows every text by the
 * same factor (up to 3.1), which put one word of a title on each line. As in the iPhone's own styles, a bigger text
 * grows less. Keep each at 2 or more: text that can double in size is what accessibility rules ask for.
 */
export const maxGrowth: Record<TypeName, number> = { title: 2, heading: 2.2, body: 2.5, small: 2.75 };

/**
 * How many times its size a `variant` text is right now, for a size or a layout that has to follow it.
 * A row that only needs a second line for its text wraps instead (`flexWrap`).
 */
export function useTextGrowth(variant: TypeName): number {
  return Math.min(useWindowDimensions().fontScale, maxGrowth[variant]);
}

/**
 * Room for Arabic letters that reach past their line. A text cuts off whatever leaves its box, and this font's letters
 * use more than the height it declares: the dots under a final «ي» and the damma of «أُ» were cut. The padding gives
 * them room to be drawn and the equal negative margin gives the space back, so nothing on the screen moves.
 * - One size for every text: rows that line texts up by their baseline do not count the padding.
 * - A browser does not cut the letters, and there the padding would show part of a line hidden by `numberOfLines`.
 * - A text that sets its own vertical padding or margin loses this: put that spacing on a View around it.
 */
export const letterRoom = Platform.OS === 'web' ? {} : { paddingVertical: 6, marginVertical: -6 };

export function useTheme(): { colors: Colors; isDark: boolean } {
  const isDark = useColorScheme() === 'dark';
  return { colors: isDark ? colors.dark : colors.light, isDark };
}

/** A soft raised look for cards and floating bars (iOS shadow plus Android elevation). */
export function raised(c: Colors, level: 1 | 2 = 1) {
  return level === 1
    ? { shadowColor: c.shadow, shadowOpacity: 0.07, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 2 }
    : { shadowColor: c.shadow, shadowOpacity: 0.14, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 6 };
}
