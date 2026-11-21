import { useEffect, useRef } from 'react';

import { currentLang } from '@/i18n';

import { useAuth } from './AuthProvider';
import { useBackend } from './BackendProvider';

/**
 * The device's language is the truth. When a customer is ready and the saved locale differs (a save that
 * failed earlier, or a language changed signed out), send it once per app start, quietly.
 */
export function useSyncLocale(): void {
  const backend = useBackend();
  const { status, profile } = useAuth();
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current || status !== 'ready' || !profile) return;
    const lang = currentLang();
    if (profile.locale === lang) return;
    sent.current = true;
    backend.updateProfile({ locale: lang }).catch(() => {});
  }, [backend, status, profile]);
}
