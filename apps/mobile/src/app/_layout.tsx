import {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_600SemiBold,
  IBMPlexSansArabic_700Bold,
  useFonts,
} from '@expo-google-fonts/ibm-plex-sans-arabic';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';

import { AuthGate } from '@/features/auth/AuthGate';
import { initI18n, useLang } from '@/i18n';
import '@/data/supabase/register';
import { AppProviders } from '@/state/AppProviders';
import { useStatusBarOptions } from '@/theme/LightStatusBar';

// Without this the router's fallback start screen is the first route by name, which is the code screen.
export const unstable_settings = { anchor: '(tabs)' };

SplashScreen.preventAutoHideAsync().catch(() => {});

const RootStack = () => <Stack screenOptions={{ headerShown: false, ...useStatusBarOptions() }} />;

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    IBMPlexSansArabic_400Regular,
    IBMPlexSansArabic_600SemiBold,
    IBMPlexSansArabic_700Bold,
  });
  const [langReady, setLangReady] = useState(false);
  // Screens already on the stack (the tab bar included) read their text once; remount them when the language
  // changes without an app reload, which happens when the layout direction did not need to change.
  const lang = useLang();

  useEffect(() => {
    initI18n()
      .catch(() => {})
      .finally(() => setLangReady(true));
  }, []);

  const ready = (fontsLoaded || fontError) && langReady;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;
  return (
    <AppProviders>
      <StatusBar style="auto" />
      <AuthGate>
        <RootStack key={lang} />
      </AuthGate>
    </AppProviders>
  );
}
