import { useState } from 'react';
import { Linking } from 'react-native';

/** Opens a link (a tel: number, a map); `failed` is true when the device could not open it. */
export function useOpenLink() {
  const [failed, setFailed] = useState(false);
  const open = (url: string) => {
    setFailed(false);
    Linking.openURL(url).catch(() => setFailed(true));
  };
  return { open, failed };
}
