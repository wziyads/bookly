import { Platform } from 'react-native';

/** A URL the device's maps app opens: Apple Maps on iOS, a geo: intent on Android, Google Maps on the web. */
export function mapsUrl(lat: number, lng: number, label: string): string {
  const q = encodeURIComponent(label);
  if (Platform.OS === 'ios') return `https://maps.apple.com/?ll=${lat},${lng}&q=${q}`;
  if (Platform.OS === 'android') return `geo:${lat},${lng}?q=${lat},${lng}(${q})`;
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}
