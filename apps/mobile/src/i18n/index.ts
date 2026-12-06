import AsyncStorage from '@react-native-async-storage/async-storage';
import { reloadAppAsync } from 'expo';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { createInstance, type TOptions } from 'i18next';
import { useSyncExternalStore } from 'react';
import { I18nManager, Platform, Settings } from 'react-native';

import { isolateOther } from '@/lib/bidi';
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

// i18next's own options among the values, not text to show.
const OWN_OPTIONS = new Set(['lng', 'defaultValue']);

/** The values put into a string: one in the other direction does not disturb the words around it (see isolateOther). */
const values = (options: Record<string, unknown>): Record<string, unknown> => {
  const lang: Lang = options.lng === 'en' || options.lng === 'ar' ? options.lng : currentLang();
  return Object.fromEntries(Object.entries(options).map(([k, v]) => [k, typeof v === 'string' && !OWN_OPTIONS.has(k) ? isolateOther(v, lang) : v]));
};

/** A translated string; in Arabic a «·» that touches a number becomes «،» (see separateNumbers). */
export const t = (key: string, options?: Record<string, unknown>): string =>
  separateNumbers(i18n.t(key, (options ? values(options) : {}) as TOptions), currentLang());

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

// iOS draws its own controls (switches, a text field's clear button, system alerts and permission prompts) in the
// app's language, which it reads at launch from the app's AppleLanguages setting; Settings › Bookly › Language writes
// the same setting. SYSTEM_KEY remembers what the app last saved there, to tell a choice made in iOS Settings apart.
const SYSTEM_KEY = 'system-lang';

/** Not in Expo Go, whose settings are its own: writing there would change Expo Go's language. */
const ownIosSettings = (): boolean =>
  Platform.OS === 'ios' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

/** The app language a locale code stands for ('en-SA' is English), if any. */
const asLang = (code: unknown): Lang | null =>
  typeof code !== 'string' ? null : code.startsWith('ar') ? 'ar' : code.startsWith('en') ? 'en' : null;

const iosFirstLanguage = (): Lang | null => {
  const list: unknown = Settings.get('AppleLanguages');
  return Array.isArray(list) ? asLang(list[0]) : null;
};

/** A language picked for the app in iOS Settings since the app last saved one there; null when there is none. */
async function languageChosenInSettings(): Promise<Lang | null> {
  if (!ownIosSettings()) return null;
  const saved = await AsyncStorage.getItem(SYSTEM_KEY);
  const first = iosFirstLanguage();
  return saved && first && first !== saved ? first : null;
}

/** Saves the app's language for iOS when iOS would otherwise use another, so its controls follow from the next launch. */
async function applySystemLanguage(lang: Lang) {
  if (!ownIosSettings()) return;
  if (iosFirstLanguage() !== lang) Settings.set({ AppleLanguages: [lang] });
  if ((await AsyncStorage.getItem(SYSTEM_KEY)) !== lang) await AsyncStorage.setItem(SYSTEM_KEY, lang);
}

async function reloadIfDirectionChanged(lang: Lang) {
  await applySystemLanguage(lang);
  if (!applyDirection(lang)) {
    await AsyncStorage.removeItem(RELOAD_KEY);
    return;
  }
  if ((await AsyncStorage.getItem(RELOAD_KEY)) === lang) return;
  await AsyncStorage.setItem(RELOAD_KEY, lang);
  await reloadAppAsync();
}

/**
 * Reads the saved language (Arabic when none), or one picked for the app in iOS Settings since, switches to it and
 * makes sure the direction matches.
 */
export async function initI18n(): Promise<Lang> {
  const saved = await AsyncStorage.getItem(STORAGE_KEY);
  const chosen = await languageChosenInSettings();
  if (chosen) await AsyncStorage.setItem(STORAGE_KEY, chosen);
  const lang: Lang = chosen ?? (saved === 'en' ? 'en' : 'ar');
  await i18n.changeLanguage(lang);
  await reloadIfDirectionChanged(lang);
  return lang;
}

export async function setLanguage(lang: Lang): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, lang);
  await i18n.changeLanguage(lang);
  await reloadIfDirectionChanged(lang);
}
