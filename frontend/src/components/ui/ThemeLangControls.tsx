import { Moon, Sun } from 'lucide-react';
import { useThemeStore } from '@/store/useThemeStore';
import { useTranslation } from '@/store/useLocaleStore';

export function ThemeLangControls() {
  const { theme, toggleTheme } = useThemeStore();
  const { t, locale, setLocale } = useTranslation();

  return (
    <div className="inline-flex items-center gap-2">
      <div
        role="group"
        aria-label={t('common.languageToggle')}
        className="inline-flex rounded-xl border border-olive-200 bg-olive-100/80 p-0.5 text-xs font-semibold dark:border-olive-700 dark:bg-olive-900"
      >
        <button
          type="button"
          onClick={() => setLocale('vi')}
          aria-pressed={locale === 'vi'}
          className={`rounded-lg px-2.5 py-1 transition-colors ${
            locale === 'vi'
              ? 'bg-olive-800 text-olive-50 shadow-sm dark:bg-olive-500 dark:text-olive-950'
              : 'text-olive-600 hover:text-olive-900 dark:text-olive-400 dark:hover:text-olive-100'
          }`}
        >
          VN
        </button>
        <button
          type="button"
          onClick={() => setLocale('en')}
          aria-pressed={locale === 'en'}
          className={`rounded-lg px-2.5 py-1 transition-colors ${
            locale === 'en'
              ? 'bg-olive-800 text-olive-50 shadow-sm dark:bg-olive-500 dark:text-olive-950'
              : 'text-olive-600 hover:text-olive-900 dark:text-olive-400 dark:hover:text-olive-100'
          }`}
        >
          EN
        </button>
      </div>

      <button
        type="button"
        onClick={toggleTheme}
        title={theme === 'dark' ? t('common.themeLight') : t('common.themeDark')}
        aria-label={theme === 'dark' ? t('common.themeLight') : t('common.themeDark')}
        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-olive-200 bg-white text-olive-700 transition hover:border-olive-400 hover:bg-olive-100 dark:border-olive-700 dark:bg-olive-900 dark:text-olive-200 dark:hover:border-olive-500"
      >
        {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
      </button>
    </div>
  );
}
