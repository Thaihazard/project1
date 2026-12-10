import { useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { login, loginWithFirebase } from '../api/login';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { ThemeLangControls } from '@/components/ui/ThemeLangControls';
import { useAuthStore } from '@/store/useAuthStore';
import { useTranslation } from '@/store/useLocaleStore';

const firebaseAuthConfigured = Boolean(
  import.meta.env.VITE_FIREBASE_API_KEY
  && import.meta.env.VITE_FIREBASE_AUTH_DOMAIN
  && import.meta.env.VITE_FIREBASE_PROJECT_ID
  && import.meta.env.VITE_FIREBASE_APP_ID,
);

function GoogleMark() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1Z" />
      <path fill="#EA4335" d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1c.95-2.84 3.6-4.95 6.72-4.95Z" />
    </svg>
  );
}

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [pendingRole, setPendingRole] = useState('');

  const { t } = useTranslation();
  const setSession = useAuthStore((state) => state.login);
  const navigate = useNavigate();
  const location = useLocation();
  const requestedLocation = (location.state as { from?: { pathname?: string; search?: string; hash?: string } } | null)?.from;
  const returnTo = requestedLocation?.pathname
    ? `${requestedLocation.pathname}${requestedLocation.search ?? ''}${requestedLocation.hash ?? ''}`
    : null;

  async function authenticate(credentials: { username: string; password: string; role?: string }) {
    setError('');
    setPendingRole(credentials.role ?? 'manual');
    try {
      const session = await login(credentials.username, credentials.password);
      setSession({
        id: session.user.id,
        name: session.user.username,
        role: session.user.role,
        employeeId: session.user.employeeId,
        permissions: session.user.permissions,
      }, session.accessToken, session.refreshToken);
      navigate(returnTo ?? '/', { replace: true });
    } catch (cause: unknown) {
      const message = (cause as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setError(message ?? t('login.errorFallback'));
    } finally {
      setPendingRole('');
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void authenticate({ username, password });
  }

  async function authenticateWithGoogle() {
    setError('');
    setPendingRole('firebase');
    try {
      const { signInWithGoogle } = await import('@/lib/firebase');
      const googleResult = await signInWithGoogle();
      const idToken = await googleResult.user.getIdToken();
      const session = await loginWithFirebase(idToken);
      setSession({
        id: session.user.id,
        name: session.user.username,
        role: session.user.role,
        employeeId: session.user.employeeId,
        permissions: session.user.permissions,
      }, session.accessToken, session.refreshToken);
      navigate(returnTo ?? '/', { replace: true });
    } catch (cause: unknown) {
      const errObj = cause as { response?: { data?: { detail?: string } }; message?: string };
      setError(errObj.response?.data?.detail ?? errObj.message ?? t('login.googleErrorFallback'));
    } finally {
      setPendingRole('');
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center px-4 pb-8 pt-20 sm:p-8">
      <div className="absolute left-4 top-4 flex items-center gap-3 sm:left-6 sm:top-6">
        <BrandLogo size={36} />
        <div className="min-w-0">
          <span className="block truncate text-base font-bold tracking-tight text-olive-950 dark:text-olive-50">
            {t('brand.name')}
          </span>
          <span className="hidden truncate text-[11px] font-medium text-olive-600 dark:text-olive-400 sm:block">
            {t('brand.tagline')}
          </span>
        </div>
      </div>

      <div className="absolute right-4 top-4 sm:right-6 sm:top-6">
        <ThemeLangControls />
      </div>

      <section className="w-full max-w-[420px] rounded-2xl border border-olive-200/90 bg-white/95 p-7 shadow-2xl backdrop-blur-sm dark:border-olive-700/70 dark:bg-olive-900/95 sm:p-9">
        <div className="text-center">
          <h1 className="text-2xl font-bold tracking-tight text-olive-950 dark:text-olive-50">
            {t('login.submitBtn')}
          </h1>
          <p className="mt-1.5 text-xs font-medium text-olive-500 dark:text-olive-400">
            {t('login.welcomeTitle')}
          </p>
        </div>

        {returnTo && (
          <p className="mt-4 rounded-xl border border-olive-200 bg-olive-50 px-3.5 py-2.5 text-center text-xs text-olive-700 dark:border-olive-700 dark:bg-olive-800/70 dark:text-olive-200">
            {t('login.returnNotice')}
          </p>
        )}

        <form className="mt-6 space-y-4" onSubmit={submit}>
          <label className="block text-xs font-semibold text-olive-700 dark:text-olive-200">
            {t('login.emailLabel')}
            <input
              required
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder={t('login.emailPlaceholder')}
              className="mt-1.5 w-full rounded-xl border px-3.5 py-2.5 text-sm font-normal"
            />
          </label>

          <label className="block text-xs font-semibold text-olive-700 dark:text-olive-200">
            {t('login.passwordLabel')}
            <span className="mt-1.5 flex overflow-hidden rounded-xl border border-olive-200 bg-white focus-within:border-moss-600 focus-within:ring-2 focus-within:ring-moss-500/20 dark:border-olive-700 dark:bg-olive-950 dark:focus-within:border-moss-400 dark:focus-within:ring-moss-400/20">
              <input
                required
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={t('login.passwordPlaceholder')}
                className="min-w-0 flex-1 border-0 bg-transparent px-3.5 py-2.5 text-sm font-normal focus:ring-0"
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                className="px-3 text-olive-400 transition hover:text-olive-700 dark:hover:text-olive-200"
                aria-label={showPassword ? t('login.hidePassword') : t('login.showPassword')}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </span>
          </label>

          {error && (
            <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
              {error}
            </p>
          )}

          <button
            disabled={!!pendingRole}
            className="btn-olive mt-2 w-full py-3 text-sm font-bold shadow-sm"
          >
            {pendingRole === 'manual' ? t('login.submitting') : t('login.submitBtn')}
          </button>
        </form>

        <div className="my-5 flex items-center gap-3 text-[11px] text-olive-400">
          <span className="h-px flex-1 bg-olive-200 dark:bg-olive-700" />
          <span>{t('login.orDivider')}</span>
          <span className="h-px flex-1 bg-olive-200 dark:bg-olive-700" />
        </div>

        {firebaseAuthConfigured ? (
          <button
            type="button"
            onClick={() => void authenticateWithGoogle()}
            disabled={!!pendingRole}
            className="btn-outline-olive w-full py-2.5 text-sm"
          >
            <GoogleMark />
            <span>{pendingRole === 'firebase' ? t('login.googlePending') : t('login.googleBtn')}</span>
          </button>
        ) : (
          <p className="rounded-xl border border-olive-200 bg-olive-50 p-3 text-center text-xs text-olive-600 dark:border-olive-700 dark:bg-olive-800/50 dark:text-olive-300">
            {t('login.googleUnavailable')}
          </p>
        )}

        <p className="mt-6 text-center text-[11px] text-olive-400 dark:text-olive-500">
          {t('brand.name')} · {t('brand.humanInLoop')}
        </p>
      </section>
    </div>
  );
}
