/**
 * app/src/i18n.ts
 *
 * Minimal i18n module with AsyncStorage persistence and React context.
 * Supported locales: pt (default), en, es.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import en from '@/locales/en.json';
import es from '@/locales/es.json';
import pt from '@/locales/pt.json';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type Locale = 'en' | 'es' | 'pt';

export type LocaleKey = keyof typeof pt;

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const STORAGE_KEY = '@waiter:language';

const DEFAULT_LOCALE: Locale = 'pt';

export const SUPPORTED_LOCALES: { label: string; value: Locale }[] = [
  { label: 'Português', value: 'pt' },
  { label: 'English', value: 'en' },
  { label: 'Español', value: 'es' },
];

const dictionaries: Record<Locale, Record<string, string>> = { en, es, pt };

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

type I18nContextType = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: LocaleKey, params?: Record<string, string | number>) => string;
};

const I18nContext = createContext<I18nContextType>({
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  t: (key) => key as string,
});

function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) =>
    params[name] == null ? `{${name}}` : String(params[name])
  );
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(DEFAULT_LOCALE);

  // Load persisted locale once on mount.
  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
        if (saved === 'pt' || saved === 'en' || saved === 'es') {
          setLocaleState(saved);
        }
      })
      .catch(() => {
        // Ignore storage errors; default locale is already set.
      });
  }, []);

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    AsyncStorage.setItem(STORAGE_KEY, l).catch(() => {});
  }, []);

  const t = useCallback(
    (key: LocaleKey, params?: Record<string, string | number>): string => {
      const dict = dictionaries[locale];
      return interpolate((dict[key as string] ?? key) as string, params);
    },
    [locale],
  );

  const value = useMemo<I18nContextType>(
    () => ({ locale, setLocale, t }),
    [locale, setLocale, t],
  );

  return React.createElement(I18nContext.Provider, { value }, children);
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useI18n(): I18nContextType {
  return useContext(I18nContext);
}
