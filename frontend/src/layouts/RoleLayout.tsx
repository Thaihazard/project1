import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BrainCircuit, ChevronDown, KeyRound, LogOut, X } from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { changePassword } from '@/features/auth/api/login';
import { useAuthStore } from '@/store/useAuthStore';

type Role = 'employee' | 'manager' | 'hr';
type MenuItem = { to: string; label: string; end?: boolean };

const roleLabels: Record<Role, string> = {
  employee: 'Nhân viên',
  manager: 'Quản lý',
  hr: 'HR Admin',
};

const menus: Record<Role, MenuItem[]> = {
  employee: [
    { to: '/', label: 'Tổng quan', end: true },
    { to: '/timekeeping', label: 'Chấm công' },
    { to: '/leave', label: 'Nghỉ phép & OT' },
    { to: '/my-pay-slip', label: 'Phiếu lương của tôi' },
    { to: '/contracts', label: 'Hợp đồng của tôi' },
    { to: '/benefits', label: 'Phúc lợi' },
  ],
  manager: [
    { to: '/', label: 'Tổng quan nhóm', end: true },
    { to: '/timekeeping', label: 'Chấm công nhóm' },
    { to: '/leave', label: 'Duyệt nghỉ phép & OT' },
    { to: '/contracts', label: 'Hợp đồng nhóm' },
    { to: '/payroll', label: 'Bảng lương nhóm' },
    { to: '/my-pay-slip', label: 'Phiếu lương của tôi' },
  ],
  hr: [
    { to: '/', label: 'AI & Công bằng thu nhập', end: true },
    { to: '/employees', label: 'Nhân sự & cấp tài khoản' },
    { to: '/timekeeping', label: 'Báo cáo công' },
    { to: '/contracts', label: 'Hợp đồng nhân sự' },
    { to: '/benefits', label: 'Quản lý phúc lợi' },
    { to: '/payroll', label: 'Bảng lương toàn công ty' },
  ],
};

export default function RoleLayout() {
  const { isAuthenticated, user, logout } = useAuthStore();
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
      setPwdSuccess('Đã đổi mật khẩu thành công.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    },
    onError: (err) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setPwdSuccess('');
      setPwdError(detail || 'Không thể đổi mật khẩu. Kiểm tra lại mật khẩu hiện tại.');
    },
  });

  if (!isAuthenticated || !user) return <Outlet />;

  const role = (user.role in menus ? user.role : 'employee') as Role;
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
      setPwdError('Mật khẩu mới phải có ít nhất 12 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('Xác nhận mật khẩu mới không khớp.');
      return;
    }
    changePwdMutation.mutate();
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link to="/" className="flex items-center gap-3">
            <span className="rounded-xl bg-indigo-600 p-2.5 text-white"><BrainCircuit size={22} /></span>
            <span><b className="block text-sm">AI CompHub</b><small className="text-slate-500">Compensation intelligence</small></span>
          </Link>

          <div ref={dropdownRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className="inline-flex items-center gap-2 rounded-full border border-indigo-100 bg-indigo-50 px-3.5 py-2 text-sm font-semibold text-indigo-900 hover:bg-indigo-100"
            >
              <span>{user.name} · {roleLabels[role]}</span>
              <ChevronDown size={15} className={`transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 z-40 mt-2 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg"
              >
                <div className="border-b border-slate-100 px-4 py-2.5">
                  <p className="truncate text-sm font-semibold text-slate-900">{user.name}</p>
                  <p className="text-xs text-slate-500">{roleLabels[role]}</p>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={openPwdModal}
                  className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50"
                >
                  <KeyRound size={15} className="text-indigo-600" />
                  Đổi mật khẩu
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={signOut}
                  className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm font-medium text-rose-700 hover:bg-rose-50"
                >
                  <LogOut size={15} />
                  Thoát
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-5 sm:px-6 lg:flex-row lg:gap-8 lg:py-8">
        <aside className="w-full shrink-0 lg:w-60">
          <div className="mb-3 px-3 text-xs font-bold uppercase tracking-wider text-slate-400">Không gian {roleLabels[role]}</div>
          <nav aria-label={`Menu ${roleLabels[role]}`} className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
            {menus[role].map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `shrink-0 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors duration-150 ${
                    isActive ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-white hover:text-indigo-700'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="mt-6 hidden rounded-2xl border border-indigo-100 bg-white p-4 text-xs leading-5 text-slate-500 lg:block">
            Menu và dữ liệu hiển thị theo quyền được cấp cho tài khoản của bạn.
          </div>
        </aside>
        <div className="min-w-0 flex-1"><Outlet /></div>
      </div>

      {pwdModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setPwdModalOpen(false); }}
        >
          <section role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-3">
              <h2 className="text-lg font-bold text-slate-900">Đổi mật khẩu tài khoản</h2>
              <button type="button" onClick={() => setPwdModalOpen(false)} aria-label="Đóng" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={submitChangePassword} className="mt-4 space-y-4">
              {pwdError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{pwdError}</p>}
              {pwdSuccess && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-700">{pwdSuccess}</p>}
              <label className="block text-sm">
                Mật khẩu hiện tại
                <input
                  required
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border px-3 py-2"
                />
              </label>
              <label className="block text-sm">
                Mật khẩu mới (tối thiểu 12 ký tự)
                <input
                  required
                  type="password"
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border px-3 py-2"
                />
              </label>
              <label className="block text-sm">
                Xác nhận mật khẩu mới
                <input
                  required
                  type="password"
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border px-3 py-2"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setPwdModalOpen(false)} className="rounded-lg border px-4 py-2 text-sm font-semibold text-slate-700">
                  Đóng
                </button>
                <button disabled={changePwdMutation.isPending} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
                  {changePwdMutation.isPending ? 'Đang lưu…' : 'Cập nhật mật khẩu'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
