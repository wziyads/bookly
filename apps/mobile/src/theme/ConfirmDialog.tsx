import { useIsFocused } from 'expo-router';
import { useContext, useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, KeyboardAvoidingView, Modal, Platform, ScrollView, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { radius, space, useTheme } from './tokens';
import { Button, Txt } from './ui';

/**
 * An in-app confirmation. The confirm button is the destructive one when `destructive`; keeping things as
 * they are is always the plain secondary button. While `loading` neither button can be pressed. Content too tall for the screen
 * (large text, a small phone) scrolls above the buttons. It steps aside while another page is in front (a notification opened it).
 */
export function ConfirmDialog({
  visible: wanted,
  title,
  children,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  loading = false,
  destructive = false,
  confirmDisabled = false,
}: {
  visible: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  loading?: boolean;
  destructive?: boolean;
  confirmDisabled?: boolean;
}) {
  const { colors } = useTheme();
  const insets = useContext(SafeAreaInsetsContext);
  const visible = useIsFocused() && wanted;
  useEffect(() => {
    // Android moves focus into a Modal by itself; iOS needs the title announced.
    if (visible && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(title);
  }, [visible, title]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={loading ? undefined : onCancel}>
      {/* A text field in the dialog (a reason, say) must not hide the buttons under the keyboard. */}
      <KeyboardAvoidingView testID="confirm-dialog-keyboard" behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <View
        testID="confirm-dialog-scrim"
        accessibilityViewIsModal
        style={{ flex: 1, justifyContent: 'center', paddingHorizontal: space.xl, paddingTop: Math.max(space.xl, insets?.top ?? 0),
          paddingBottom: Math.max(space.xl, insets?.bottom ?? 0), backgroundColor: colors.scrim }}>
        <View
          style={{
            flexShrink: 1,
            gap: space.lg,
            padding: space.xl,
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface,
          }}>
          <ScrollView testID="confirm-dialog-body" alwaysBounceVertical={false} keyboardShouldPersistTaps="handled"
            style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: space.lg }}>
            <Txt variant="heading" heading>{title}</Txt>
            {children}
          </ScrollView>
          <View style={{ gap: space.md }}>
            <Button label={confirmLabel} variant={destructive ? 'danger' : 'primary'} onPress={onConfirm} loading={loading} disabled={confirmDisabled} />
            <Button label={cancelLabel} variant="secondary" onPress={onCancel} disabled={loading} />
          </View>
        </View>
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
