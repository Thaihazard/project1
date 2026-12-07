import { en } from './en.ts';
import { vi, type TranslationKey } from './vi.ts';

export type Locale = 'vi' | 'en';

export const dictionaries: Record<Locale, Record<TranslationKey, string>> = {
  vi,
  en,
};

export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  let template = dictionaries[locale]?.[key] ?? vi[key] ?? key;
  if (!params) return template;
  for (const [paramKey, paramValue] of Object.entries(params)) {
    template = template.replace(new RegExp(`\\{\\{${paramKey}\\}\\}`, 'g'), String(paramValue));
  }
  return template;
}

export type { TranslationKey };
