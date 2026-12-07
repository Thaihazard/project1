import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Briefcase,
  CalendarCheck,
  ChevronDown,
  Clock,
  FileText,
  Gift,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Receipt,
  ShieldCheck,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { ThemeLangControls } from '@/components/ui/ThemeLangControls';
import { changePassword } from '@/features/auth/api/login';
import type { TranslationKey } from '@/i18n/vi';
import { useAuthStore } from '@/store/useAuthStore';
import { useTranslation } from '@/store/useLocaleStore';

type Role = 'employee' | 'manager' | 'hr';
type MenuItem = { to: string; labelKey: TranslationKey; icon: LucideIcon; end?: boolean; group?: 'primary' | 'secondary' };

const roleKeys: Record<Role, TranslationKey> = {
  employee: 'role.employee',
  manager: 'role.manager',
  hr: 'role.hr',
};

const menus: Record<Role, MenuItem[]> = {
  employee: [
    { to: '/', labelKey: 'nav.overview', icon: LayoutDashboard, end: true, group: 'primary' },
    { to: '/timekeeping', labelKey: 'nav.timekeeping', icon: Clock, group: 'primary' },
    { to: '/leave', labelKey: 'nav.leave', icon: CalendarCheck, group: 'primary' },
    { to: '/my-pay-slip', labelKey: 'nav.myPayslip', icon: Receipt, group: 'secondary' },
    { to: '/contracts', labelKey: 'nav.myContracts', icon: FileText, group: 'secondary' },
    { to: '/benefits', labelKey: 'nav.benefits', icon: Gift, group: 'secondary' },
  ],
  manager: [
    { to: '/', labelKey: 'nav.teamOverview', icon: LayoutDashboard, end: true, group: 'primary' },
    { to: '/timekeeping', labelKey: 'nav.teamTimekeeping', icon: Clock, group: 'primary' },
    { to: '/leave', labelKey: 'nav.approveLeave', icon: CalendarCheck, group: 'primary' },
    { to: '/contracts', labelKey: 'nav.teamContracts', icon: Briefcase, group: 'secondary' },
    { to: '/payroll', labelKey: 'nav.teamPayroll', icon: Wallet, group: 'secondary' },
    { to: '/my-pay-slip', labelKey: 'nav.myPayslip', icon: Receipt, group: 'secondary' },
  ],
  hr: [
    { to: '/', labelKey: 'nav.hrAiOverview', icon: LayoutDashboard, end: true, group: 'primary' },
    { to: '/employees', labelKey: 'nav.employees', icon: Users, group: 'primary' },
    { to: '/timekeeping', labelKey: 'nav.workReport', icon: Clock, group: 'primary' },
    { to: '/contracts', labelKey: 'nav.hrContracts', icon: FileText, group: 'secondary' },
    { to: '/benefits', labelKey: 'nav.hrBenefits', icon: Gift, group: 'secondary' },
    { to: '/payroll', labelKey: 'nav.companyPayroll', icon: Wallet, group: 'secondary' },
  ],
};

export default function RoleLayout() {
  const { isAuthenticated, user, logout } = useAuthStore();
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [menuOpen, setMenuOpen] = useState(false);
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const changePwdMutation = useMutation({
    mutationFn: () => changePassword(currentPassword, newPassword),
    onSuccess: () => {
      setPwdError('');
      setPwdSuccess(t('account.pwdSuccess'));
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    },
    onError: (err) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setPwdSuccess('');
      setPwdError(detail || t('account.pwdGenericErr'));
    },
  });

  if (!isAuthenticated || !user) return <Outlet />;

  const role = (user.role in menus ? user.role : 'employee') as Role;
  const roleLabel = t(roleKeys[role]);
  const primaryItems = menus[role].filter((m) => m.group !== 'secondary');
  const secondaryItems = menus[role].filter((m) => m.group === 'secondary');

  const signOut = () => {
    setMenuOpen(false);
    logout();
    queryClient.clear();
    navigate('/login', { replace: true });
  };

  const openPwdModal = () => {
    setMenuOpen(false);
    setPwdError('');
    setPwdSuccess('');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPwdModalOpen(true);
  };

  const submitChangePassword = (event: FormEvent) => {
    event.preventDefault();
    setPwdError('');
    setPwdSuccess('');
    if (newPassword.length < 12) {
      setPwdError(t('account.pwdMinErr'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError(t('account.pwdMismatchErr'));
      return;
    }
    changePwdMutation.mutate();
  };

  const renderSidebarLink = (item: MenuItem) => {
    const Icon = item.icon;
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end}
        className={({ isActive }) =>
          `flex items-center gap-3 px-6 py-3 text-sm font-medium transition-colors ${
            isActive
              ? 'bg-olive-700 font-semibold text-white dark:bg-olive-800 dark:text-olive-50'
              : 'text-olive-200/80 hover:bg-olive-700/40 hover:text-white dark:text-olive-400 dark:hover:bg-olive-900 dark:hover:text-olive-100'
          }`
        }
      >
        <Icon size={17} strokeWidth={1.8} />
        <span className="truncate">{t(item.labelKey)}</span>
      </NavLink>
    );
  };

  return (
    <div className="flex min-h-screen bg-olive-50 text-olive-900 transition-colors duration-200 dark:bg-olive-950 dark:text-olive-50">
      {/* Solid Dark-Olive Full-Height Sidebar (Finance Manager Dashboard reference) */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between bg-olive-800 py-7 text-olive-100 dark:border-r dark:border-olive-800 dark:bg-olive-950 lg:flex">
        <div>
          <Link to="/" className="flex items-center gap-3 px-6">
            <BrandLogo size={32} />
            <span className="min-w-0">
              <b className="block truncate text-base font-bold tracking-tight text-white">{t('brand.name')}</b>
              <small className="block truncate text-[11px] font-medium text-olive-300">{roleLabel}</small>
            </span>
          </Link>

          <nav aria-label={roleLabel} className="mt-10 flex flex-col">
            {primaryItems.map(renderSidebarLink)}
            <div className="my-5 mx-6 h-px bg-olive-700/70 dark:bg-olive-800" />
            {secondaryItems.map(renderSidebarLink)}
          </nav>
        </div>

        <div className="mx-5 rounded-xl bg-olive-900/40 p-4 text-xs leading-5 text-olive-300 dark:bg-olive-900/70">
          <div className="mb-1 flex items-center gap-1.5 font-semibold text-olive-100">
            <ShieldCheck size={14} className="text-olive-300" />
            <span>{t('brand.humanInLoop')}</span>
          </div>
          {t('role.sidebarNote')}
        </div>
      </aside>

      {/* Right main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean minimal top bar — NO profile icon / avatar */}
        <header className="sticky top-0 z-30 border-b border-olive-200/80 bg-white/90 backdrop-blur-md dark:border-olive-800 dark:bg-olive-900/90">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
            <div className="flex items-center gap-3">
              <Link to="/" className="flex items-center gap-2 lg:hidden">
                <b className="text-sm font-bold text-olive-900 dark:text-olive-50">{t('brand.name')}</b>
              </Link>
              <div className="hidden items-center gap-2 rounded-xl border border-olive-200 bg-olive-50 px-3.5 py-1.5 text-xs font-medium text-olive-600 dark:border-olive-700 dark:bg-olive-950 dark:text-olive-300 sm:inline-flex">
                <span>{t('role.workspace', { role: roleLabel })}</span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <ThemeLangControls />

              {/* Text-only account menu trigger (no profile icon) */}
              <div ref={dropdownRef} className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  className="inline-flex items-center gap-2 rounded-xl border border-olive-200 bg-white px-3.5 py-2 text-xs font-semibold text-olive-900 transition hover:border-olive-400 hover:bg-olive-50 dark:border-olive-700 dark:bg-olive-950 dark:text-olive-100 dark:hover:border-olive-500"
                >
                  <span className="max-w-[160px] truncate">{user.name}</span>
                  <span className="hidden text-olive-400 sm:inline">· {roleLabel}</span>
                  <ChevronDown size={14} className={`text-olive-500 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
                </button>

                {menuOpen && (
                  <div
                    role="menu"
                    className="surface-card absolute right-0 z-40 mt-2 w-56 overflow-hidden py-1.5 shadow-xl"
                  >
                    <div className="border-b border-olive-100 px-4 py-2.5 dark:border-olive-800">
                      <p className="truncate text-sm font-bold text-olive-950 dark:text-olive-50">{user.name}</p>
                      <p className="mt-0.5 text-xs font-medium text-olive-500 dark:text-olive-400">{roleLabel}</p>
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={openPwdModal}
                      className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm font-medium text-olive-700 transition hover:bg-olive-50 dark:text-olive-200 dark:hover:bg-olive-800"
                    >
                      <KeyRound size={15} className="text-olive-600 dark:text-olive-400" />
                      {t('account.changePassword')}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={signOut}
                      className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
                    >
                      <LogOut size={15} />
                      {t('account.logout')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Mobile horizontal navigation */}
          <nav aria-label={roleLabel} className="flex gap-1.5 overflow-x-auto border-t border-olive-100 px-4 py-2 dark:border-olive-800 lg:hidden">
            {menus[role].map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                      isActive
                        ? 'bg-olive-800 text-white dark:bg-olive-500 dark:text-olive-950'
                        : 'text-olive-600 hover:bg-olive-100 dark:text-olive-400 dark:hover:bg-olive-800'
                    }`
                  }
                >
                  <Icon size={14} />
                  <span>{t(item.labelKey)}</span>
                </NavLink>
              );
            })}
          </nav>
        </header>

        {/* Main page content */}
        <div className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:py-8">
          <Outlet />
        </div>

        <footer className="border-t border-olive-200/80 bg-white/70 px-6 py-3.5 text-xs text-olive-500 dark:border-olive-800 dark:bg-olive-900/60 dark:text-olive-400">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <span>© 2026 {t('brand.footer')}</span>
            <span className="inline-flex items-center gap-1.5 font-medium text-olive-700 dark:text-olive-300">
              <ShieldCheck size={14} />
              {t('brand.humanInLoop')}
            </span>
          </div>
        </footer>
      </div>

      {/* Change Password Modal */}
      {pwdModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-olive-950/65 p-4 backdrop-blur-sm"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setPwdModalOpen(false); }}
        >
          <section role="dialog" aria-modal="true" className="surface-card w-full max-w-md p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-olive-100 pb-3 dark:border-olive-800">
              <h2 className="text-lg font-bold text-olive-950 dark:text-olive-50">{t('account.pwdModalTitle')}</h2>
              <button type="button" onClick={() => setPwdModalOpen(false)} aria-label={t('common.close')} className="rounded-lg p-1.5 text-olive-400 hover:bg-olive-100 dark:hover:bg-olive-800">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={submitChangePassword} className="mt-4 space-y-4">
              {pwdError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">{pwdError}</p>}
              {pwdSuccess && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">{pwdSuccess}</p>}
              <label className="block text-sm font-medium text-olive-700 dark:text-olive-200">
                {t('account.pwdCurrent')}
                <input
                  required
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border px-3 py-2.5 text-sm"
                />
              </label>
              <label className="block text-sm font-medium text-olive-700 dark:text-olive-200">
                {t('account.pwdNew')}
                <input
                  required
                  type="password"
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border px-3 py-2.5 text-sm"
                />
              </label>
              <label className="block text-sm font-medium text-olive-700 dark:text-olive-200">
                {t('account.pwdConfirm')}
                <input
                  required
                  type="password"
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border px-3 py-2.5 text-sm"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setPwdModalOpen(false)} className="btn-outline-olive">
                  {t('common.close')}
                </button>
                <button disabled={changePwdMutation.isPending} className="btn-olive">
                  {changePwdMutation.isPending ? t('common.saving') : t('account.pwdSubmit')}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
