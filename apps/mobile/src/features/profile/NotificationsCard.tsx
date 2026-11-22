import { useState } from 'react';
import { Linking } from 'react-native';

import { t } from '@/i18n';
import { usePush } from '@/state/PushProvider';
import { useTheme } from '@/theme/tokens';
import { Button, Card, Txt } from '@/theme/ui';

/** Profile: turn notifications on for this device, or say why they cannot be. */
export function NotificationsCard() {
  const { colors } = useTheme();
  const { state, enable } = usePush();
  const [busy, setBusy] = useState(false);
  const on = state === 'on';
  const problem = state === 'denied' || state === 'no_device' || state === 'not_configured' || state === 'failed' ? state : null;
  const press = async () => {
    setBusy(true);
    try { await enable(); } finally { setBusy(false); }
  };
  return (
    <Card>
      <Txt variant="heading">{t('notify.title')}</Txt>
      <Txt muted>{t('notify.hint')}</Txt>
      {on ? <Txt color={colors.primary}>{t('notify.on')}</Txt> : null}
      {problem ? <Txt color={problem === 'failed' ? colors.danger : colors.accent}>{t(`notify.${problem}`)}</Txt> : null}
      {state === 'denied' ? (
        <Button label={t('notify.openSettings')} variant="secondary" onPress={() => void Linking.openSettings().catch(() => {})} />
      ) : null}
      {/* Turning on cannot help on a simulator, in a build without push, or once refused (the settings decide). */}
      {on || state === 'no_device' || state === 'not_configured' || state === 'denied' ? null : (
        <Button label={t('notify.enable')} variant="secondary" loading={busy} onPress={() => void press()} />
      )}
    </Card>
  );
}
