import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { useAuth } from '@/state/AuthProvider';
import { useSyncLocale } from '@/state/useSyncLocale';
import { useTheme } from '@/theme/tokens';

import { ProfileLoadFailed } from './ProfileLoadFailed';

/**
 * Covers the app with the retry view while a signed-in customer's profile cannot be loaded. The app stays mounted
 * underneath (hidden from screen readers and touch), so a retry that works returns the customer to the screen they were on.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const { profileError } = useAuth();
  const { colors } = useTheme();
  useSyncLocale();
  const failed = Boolean(profileError);
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{ flex: 1 }}
        accessibilityElementsHidden={failed}
        importantForAccessibility={failed ? 'no-hide-descendants' : 'auto'}
        pointerEvents={failed ? 'none' : 'auto'}
      >
        {children}
      </View>
      {failed ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]}>
          <ProfileLoadFailed />
        </View>
      ) : null}
    </View>
  );
}
