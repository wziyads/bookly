import { useEffect, useRef } from 'react';

import { currentLang } from '@/i18n';

import { useAuth } from './AuthProvider';
import { useBackend } from './BackendProvider';

/**
 * The device's language is the truth. When a customer is ready and the saved locale differs (a save that
 * failed earlier, or a language changed signed out), send it once per customer per app start, quietly.
 */
export function useSyncLocale(): void {
  const backend = useBackend();
  const { status, profile } = useAuth();
  const sentFor = useRef<string | null>(null);
  useEffect(() => {
    if (status !== 'ready' || !profile || sentFor.current === profile.id) return;
    const lang = currentLang();
    if (profile.locale === lang) return;
    sentFor.current = profile.id;
    backend.updateProfile({ locale: lang }).catch(() => {});
  }, [backend, status, profile]);
}
