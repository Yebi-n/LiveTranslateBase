import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { NativeModules, Platform } from 'react-native';

import en from './en.json';
import ko from './ko.json';
import ja from './ja.json';
import zh from './zh.json';
import fr from './fr.json';
import de from './de.json';

export const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'ko', label: '한국어' },
  { code: 'ja', label: '日本語' },
  { code: 'zh', label: '中文' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
];

const SUPPORTED_CODES = SUPPORTED_LANGUAGES.map(l => l.code);

function detectDeviceLanguage(): string {
  const locale =
    Platform.OS === 'ios'
      ? NativeModules.SettingsManager?.settings?.AppleLanguages?.[0]
      : NativeModules.I18nManager?.localeIdentifier;
  const lang = (locale ?? 'en').substring(0, 2).toLowerCase();
  return SUPPORTED_CODES.includes(lang) ? lang : 'en';
}

const resources = { en, ko, ja, zh, fr, de } as const;

i18n
  .use(initReactI18next)
  .init({
    resources: Object.fromEntries(
      Object.entries(resources).map(([lang, translations]) => [
        lang,
        { translation: translations },
      ])
    ),
    lng: detectDeviceLanguage(),
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
    compatibilityJSON: 'v4',
  });

export default i18n;
