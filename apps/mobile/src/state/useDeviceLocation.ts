import * as Location from 'expo-location';
import { useRef, useState } from 'react';

export type Locating = 'idle' | 'busy' | 'denied' | 'failed';

/** How long the device may take to find the location before the person is told and offered a retry. */
const LOCATION_TIMEOUT_MS = 15_000;

/** The device's position, or a rejection once `ms` have passed without one. */
function positionWithin(ms: number, accuracy: Location.Accuracy): Promise<Location.LocationObject> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('location timeout')), ms); });
  return Promise.race([Location.getCurrentPositionAsync({ accuracy }), timeout]).finally(() => clearTimeout(timer));
}

/**
 * Where this device is, only when the person taps for it (`locate`), given up after 15 seconds. `exact` takes the most careful
 * reading; `onFound` also gets how many metres it may be off (null when the device does not say).
 */
export function useDeviceLocation(onFound: (lat: number, lng: number, accuracy: number | null) => void, { exact = false } = {}) {
  const [state, setState] = useState<Locating>('idle');
  const attempt = useRef(0); // a late answer from an attempt given up (or replaced) is ignored
  const locate = async () => {
    const mine = ++attempt.current;
    setState('busy');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (mine !== attempt.current) return;
      if (!permission.granted) {
        setState('denied');
        return;
      }
      const { coords } = await positionWithin(LOCATION_TIMEOUT_MS, exact ? Location.Accuracy.High : Location.Accuracy.Balanced);
      if (mine !== attempt.current) return;
      onFound(coords.latitude, coords.longitude, coords.accuracy);
      setState('idle');
    } catch {
      if (mine === attempt.current) setState('failed');
    }
  };
  return { state, locate };
}
