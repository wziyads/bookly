import { Image, ScrollView } from 'react-native';

import { radius, space } from '@/theme/tokens';

const HEIGHT = 180;

/** The business's photos, side by side; a photo without a url (not readable) is skipped. */
export function PhotoStrip({ photos, urls }: { photos: string[]; urls: Record<string, string> }) {
  const shown = photos.filter((p) => urls[p]);
  if (!shown.length) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
      {shown.map((p) => (
        <Image key={p} testID="business-photo" accessibilityIgnoresInvertColors source={{ uri: urls[p] }}
          style={{ width: HEIGHT * 1.4, height: HEIGHT, borderRadius: radius.md }} />
      ))}
    </ScrollView>
  );
}
