import AsyncStorage from '@react-native-async-storage/async-storage';
import { reloadAppAsync } from 'expo';
import { createInstance, type TOptions } from 'i18next';
import { useSyncExternalStore } from 'react';
import { I18nManager, Platform, Settings } from 'react-native';

import { separateNumbers } from '@/lib/separator';

import { ar } from './ar';
import { en } from './en';

export type Lang = 'ar' | 'en';

const STORAGE_KEY = 'lang';
// Language we already reloaded for; stops a reload loop when the device ignores the forced direction.
const RELOAD_KEY = 'rtl-reload-for';

// Initialised synchronously so t() works from the first render; Arabic until the saved choice is read.
const i18n = createInstance();
i18n.init({
  lng: 'ar',
  fallbackLng: 'ar',
  resources: { ar: { translation: ar }, en: { translation: en } },
  interpolation: { escapeValue: false },
  initAsync: false,
});

/** A translated string; in Arabic a «·» that touches a number becomes «،» (see separateNumbers). */
export const t = (key: string, options?: Record<string, unknown>): string =>
  separateNumbers(i18n.t(key, (options ?? {}) as TOptions), currentLang());

export const currentLang = (): Lang => (i18n.language === 'en' ? 'en' : 'ar');

const onLangChange = (cb: () => void) => {
  i18n.on('languageChanged', cb);
  return () => i18n.off('languageChanged', cb);
};
/** The current language, re-rendering the caller when it changes. */
export const useLang = (): Lang => useSyncExternalStore(onLangChange, currentLang, currentLang);

/** Sets the layout direction for a language; returns true when it changed (the app must reload to show it). */
function applyDirection(lang: Lang): boolean {
  const rtl = lang === 'ar';
  I18nManager.allowRTL(rtl);
  I18nManager.forceRTL(rtl);
  return I18nManager.isRTL !== rtl;
}

/**
 * iOS draws its own controls (switches, a text field's clear button, system alerts and permission prompts) in the
 * app's language, which it reads at launch from the app's AppleLanguages setting. Saving the app's choice there makes
 * them follow the app from the next launch, also on a phone set to another language.
 */
function applySystemLanguage(lang: Lang) {
  if (Platform.OS !== 'ios') return;
  const current: unknown = Settings.get('AppleLanguages');
  if (Array.isArray(current) && current.length === 1 && current[0] === lang) return;
  Settings.set({ AppleLanguages: [lang] });
}

async function reloadIfDirectionChanged(lang: Lang) {
  applySystemLanguage(lang);
  if (!applyDirection(lang)) {
    await AsyncStorage.removeItem(RELOAD_KEY);
    return;
  }
  if ((await AsyncStorage.getItem(RELOAD_KEY)) === lang) return;
  await AsyncStorage.setItem(RELOAD_KEY, lang);
  await reloadAppAsync();
}

/** Reads the saved language (Arabic when none), switches to it and makes sure the direction matches. */
export async function initI18n(): Promise<Lang> {
  const saved = await AsyncStorage.getItem(STORAGE_KEY);
  const lang: Lang = saved === 'en' ? 'en' : 'ar';
  await i18n.changeLanguage(lang);
  await reloadIfDirectionChanged(lang);
  return lang;
}

export async function setLanguage(lang: Lang): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, lang);
  await i18n.changeLanguage(lang);
  await reloadIfDirectionChanged(lang);
}
