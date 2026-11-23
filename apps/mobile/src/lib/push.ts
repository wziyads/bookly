import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

export type PushProblem = 'no_device' | 'denied' | 'not_configured';
export type PushResult = { token: string; platform: 'ios' | 'android' } | { problem: PushProblem };

/** The Expo project this build belongs to; push tokens are issued per project (set by `eas init`). */
function projectId(): string | null {
  const c = Constants as unknown as { expoConfig?: { extra?: { eas?: { projectId?: string } } } | null; easConfig?: { projectId?: string } | null };
  return c.expoConfig?.extra?.eas?.projectId ?? c.easConfig?.projectId ?? null;
}

/**
 * This device's Expo push token. Only a real phone gets one; `ask` shows the system permission prompt when the
 * person has not answered it yet (never when they said no — then only the device settings can change it).
 */
export async function getPushToken(ask: boolean): Promise<PushResult> {
  if (!Device.isDevice) return { problem: 'no_device' };
  const id = projectId();
  if (!id) return { problem: 'not_configured' };
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && ask) status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return { problem: 'denied' };
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'default', importance: AndroidImportance.HIGH });
  }
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId: id });
  return { token: data, platform: Platform.OS === 'android' ? 'android' : 'ios' };
}
