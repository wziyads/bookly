import { useState } from 'react';
import { Linking, View } from 'react-native';

import type { SlotQuery } from '@/data/types';
import { t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { toAppError } from '@/lib/errors';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { usePush } from '@/state/PushProvider';
import { useDayIsFull, useMyWaiting, useStopWaiting, useWaitForDay } from '@/state/queries';
import { useRequireAuth } from '@/state/useRequireAuth';
import { space, useTheme } from '@/theme/tokens';
import { Button, ErrorText, Txt } from '@/theme/ui';

/**
 * Under "no times on this day": a full day can be waited for. It is an extra, so while the question loads or if it fails there
 * is nothing, and nothing at all while the gate is off. After the tap the request is saved first; only then the app asks for
 * notifications (from this tap). While they are off it says where to look instead, also when the customer comes back later.
 */
export function WaitForDay({ query, forSelf, returnTo }: { query: SlotQuery; forSelf: boolean; returnTo: string }) {
  const { colors } = useTheme();
  const enabled = useBackend().capabilities.waiting;
  const { status } = useAuth();
  const requireAuth = useRequireAuth();
  const push = usePush();
  const full = useDayIsFull(query, enabled);
  const mine = useMyWaiting(enabled && status === 'ready');
  const wait = useWaitForDay();
  const stop = useStopWaiting();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!enabled) return null;

  const asked = (mine.data ?? []).find((w) => !w.told && w.serviceId === query.serviceId && w.day === query.day && w.staffId === (query.staffId ?? null)
    && w.atHome === (query.atHome ?? false) && w.forSelf === forSelf && w.gender === query.gender);
  if (!asked && full.data !== true) return null;

  const ask = async () => {
    if (!requireAuth(returnTo)) return;
    setError(null);
    setBusy(true);
    try {
      await wait.mutateAsync({ ...query, forSelf });
      if (push.state !== 'on') await push.enable();
    } catch (e) {
      // Times that opened meanwhile come back by themselves (the times load again); nothing to say.
      if (toAppError(e).code !== 'times_open') setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string) => {
    setError(null);
    try { await stop.mutateAsync(id); } catch (e) { setError(errorText(e)); }
  };
  const turnOn = async () => {
    setBusy(true);
    try { await push.enable(); } finally { setBusy(false); }
  };

  return (
    <View style={{ gap: space.sm }}>
      {asked ? (
        <>
          <Txt color={colors.primary}>{t('waiting.asked')}</Txt>
          {/* Not while the phone's own question is open. "off" is also a refusal from before the app was last started. */}
          {push.state === 'on' || (busy && push.state === 'off') ? null : <Txt variant="small" muted>{t('waiting.notifOff')}</Txt>}
          {push.state === 'denied' ? (
            <Button label={t('notify.openSettings')} variant="secondary" onPress={() => void Linking.openSettings().catch(() => {})} />
          ) : push.state === 'off' || push.state === 'failed' ? (
            <Button label={t('notify.enable')} variant="secondary" loading={busy} onPress={() => void turnOn()} />
          ) : null}
          <Button label={t('waiting.stop')} variant="secondary" loading={stop.isPending} onPress={() => void remove(asked.id)} />
        </>
      ) : (
        <>
          <Button label={t('waiting.button')} variant="secondary" loading={busy} onPress={() => void ask()} />
          <Txt variant="small" muted>{t('waiting.hint')}</Txt>
        </>
      )}
      {error ? <ErrorText text={error} /> : null}
    </View>
  );
}
