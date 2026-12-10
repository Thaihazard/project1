import { create } from 'zustand';
import { translate, type Locale, type TranslationKey } from '@/i18n/translate';

const STORAGE_KEY = 'ai-comphub-locale';

function getInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'vi';
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'vi') return saved;
  } catch {
    // ignore storage errors
  }
  return 'vi';
}

function applyLocaleToDom(locale: Locale) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
  document.title = locale === 'en'
    ? 'AI CompHub — Compensation Intelligence'
    : 'AI CompHub — Hệ thống AI Quản trị Thu nhập';
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // ignore storage errors
  }
}

interface LocaleState {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
}

const initialLocale = getInitialLocale();
applyLocaleToDom(initialLocale);

export const useLocaleStore = create<LocaleState>((set, get) => ({
  locale: initialLocale,
  setLocale: (locale) => {
    applyLocaleToDom(locale);
    set({ locale });
  },
  toggleLocale: () => {
    const next: Locale = get().locale === 'vi' ? 'en' : 'vi';
    applyLocaleToDom(next);
    set({ locale: next });
  },
}));

export function useTranslation() {
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);
  const toggleLocale = useLocaleStore((s) => s.toggleLocale);
  const t = (key: TranslationKey, params?: Record<string, string | number>) =>
    translate(locale, key, params);
  return { t, locale, setLocale, toggleLocale };
}
