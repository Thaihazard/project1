import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Pagination, usePagination } from '@/components/ui/Pagination';
import api from '@/lib/axios';
import { useAuthStore } from '@/store/useAuthStore';
import { useTranslation } from '@/store/useLocaleStore';

interface LeaveRequest {
  id: string;
  employeeId: string;
  employeeName?: string | null;
  department?: string | null;
  leaveType: string;
  startDate: string;
  endDate: string;
  reason: string;
  status: string;
  leaveDays: number;
}

interface OvertimeRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  department?: string | null;
  workDate: string;
  startTime: string;
  endTime: string;
  hours: number;
  reason: string;
  status: string;
}

export default function LeaveManagementPage() {
  const [leaveType, setLeaveType] = useState('annual');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [reason, setReason] = useState('');
  const [workDate, setWorkDate] = useState('');
  const [startTime, setStartTime] = useState('18:00');
  const [endTime, setEndTime] = useState('20:00');
  const [overtimeReason, setOvertimeReason] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');

  const user = useAuthStore((state) => state.user);
  const { t, locale } = useTranslation();
  const client = useQueryClient();
  const isManager = user?.role === 'manager';
  const isHr = user?.role === 'hr';
  const isReviewer = isManager || isHr;

  const statusLabel: Record<string, string> = {
    pending: t('status.pending'),
    approved: t('status.approved'),
    rejected: t('status.rejected'),
  };
  const leaveTypeLabel: Record<string, string> = {
    annual: t('leave.annual'),
    sick: t('leave.sick'),
    personal: t('leave.personal'),
    unpaid: t('leave.unpaid'),
  };

  const leaveQuery = useQuery({
    queryKey: ['leave', isReviewer ? 'team' : 'me'],
    queryFn: async () => (await api.get<LeaveRequest[]>(isReviewer ? '/leave/requests' : '/leave/me')).data,
  });
  const overtimeQuery = useQuery({
    queryKey: ['overtime', isReviewer ? 'team' : 'me'],
    queryFn: async () => (await api.get<OvertimeRequest[]>(isReviewer ? '/overtime/requests' : '/overtime/me')).data,
  });

  const leaveMutation = useMutation({
    mutationFn: async () => (await api.post('/leave/requests', { leaveType, startDate, endDate, reason })).data,
    onSuccess: () => {
      setReason('');
      client.invalidateQueries({ queryKey: ['leave'] });
    },
  });
  const overtimeMutation = useMutation({
    mutationFn: async () => (await api.post('/overtime/requests', { workDate, startTime, endTime, reason: overtimeReason })).data,
    onSuccess: () => {
      setOvertimeReason('');
      client.invalidateQueries({ queryKey: ['overtime'] });
    },
  });
  const decisionMutation = useMutation({
    mutationFn: async ({ kind, id, decision }: { kind: 'leave' | 'overtime'; id: string; decision: 'approved' | 'rejected' }) =>
      (await api.patch(`/${kind}/requests/${id}/decision`, { decision })).data,
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['leave'] });
      client.invalidateQueries({ queryKey: ['overtime'] });
      client.invalidateQueries({ queryKey: ['ai-salary', 'team-insights'] });
    },
  });

  function submitLeave(event: FormEvent) {
    event.preventDefault();
    leaveMutation.mutate();
  }
  function submitOvertime(event: FormEvent) {
    event.preventDefault();
    overtimeMutation.mutate();
  }

  const allLeaves = leaveQuery.data ?? [];
  const allOvertime = overtimeQuery.data ?? [];
  const visibleLeaves = isReviewer && statusFilter !== 'all' ? allLeaves.filter((i) => i.status === statusFilter) : allLeaves;
  const visibleOvertime = isReviewer && statusFilter !== 'all' ? allOvertime.filter((i) => i.status === statusFilter) : allOvertime;

  const leavePager = usePagination(visibleLeaves, 10);
  const overtimePager = usePagination(visibleOvertime, 10);

  useEffect(() => {
    leavePager.resetPage();
    overtimePager.resetPage();
  }, [statusFilter]);

  return (
    <main className="mx-auto max-w-6xl space-y-6">
      <header>
        <Link to="/" className="text-xs font-semibold text-olive-700 hover:underline dark:text-olive-300">{t('common.backHome')}</Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-olive-950 dark:text-white">
          {isManager ? t('leave.mgrTitle') : t('leave.defaultTitle')}
        </h1>
        <p className="mt-1 text-sm text-olive-500 dark:text-olive-400">
          {isManager
            ? (locale === 'en' ? 'Approve or reject leave and OT requests from your department.' : 'Phê duyệt hoặc từ chối đơn nghỉ phép và đăng ký OT của nhân viên thuộc phòng ban bạn quản lý.')
            : isHr
              ? (locale === 'en' ? 'Read-only view. Approval authority belongs to Department Managers.' : 'Chế độ chỉ xem. Quyền duyệt đơn nghỉ phép và OT thuộc về Quản lý phòng ban.')
              : (locale === 'en' ? 'Submit leave requests and register overtime hours.' : 'Gửi yêu cầu nghỉ phép, nghỉ ốm, việc riêng và đăng ký làm thêm giờ.')}
        </p>
      </header>

      {isReviewer && (
        <div className="surface-card flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
            {(
              [
                ['pending', `${t('status.pending')} (${allLeaves.filter((i) => i.status === 'pending').length + allOvertime.filter((i) => i.status === 'pending').length})`],
                ['approved', t('status.approved')],
                ['rejected', t('status.rejected')],
                ['all', t('common.all')],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`rounded-xl px-3 py-1.5 transition-colors ${
                  statusFilter === key
                    ? 'bg-moss-600 text-white shadow-sm dark:bg-moss-400 dark:text-olive-950'
                    : 'bg-olive-100 text-olive-700 hover:bg-moss-50 hover:text-moss-800 dark:bg-olive-800 dark:text-olive-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {isHr && (
            <Link to="/timekeeping" className="text-xs font-semibold text-olive-700 hover:underline dark:text-olive-300">
              {t('nav.workReport')} →
            </Link>
          )}
        </div>
      )}

      {!isReviewer && (
        <div className="grid gap-5 lg:grid-cols-2">
          <form onSubmit={submitLeave} className="surface-card space-y-4 p-5">
            <h2 className="font-bold text-olive-950 dark:text-white">{locale === 'en' ? 'Submit Leave Request' : 'Tạo đơn nghỉ'}</h2>
            <label className="block text-sm font-medium">{locale === 'en' ? 'Leave type' : 'Loại nghỉ'}
              <select value={leaveType} onChange={(event) => setLeaveType(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm">
                <option value="annual">{t('leave.annual')}</option>
                <option value="sick">{t('leave.sick')}</option>
                <option value="personal">{t('leave.personal')}</option>
                <option value="unpaid">{t('leave.unpaid')}</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm font-medium">{locale === 'en' ? 'From' : 'Từ ngày'}<input required type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm" /></label>
              <label className="text-sm font-medium">{locale === 'en' ? 'To' : 'Đến ngày'}<input required type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm" /></label>
            </div>
            <label className="block text-sm font-medium">{t('common.reason')}<textarea required minLength={4} value={reason} onChange={(event) => setReason(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm" /></label>
            <button disabled={leaveMutation.isPending} className="btn-olive">{locale === 'en' ? 'Submit Leave' : 'Gửi đơn nghỉ'}</button>
            {leaveMutation.isError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">Unable to submit leave request.</p>}
          </form>

          <form onSubmit={submitOvertime} className="surface-card space-y-4 p-5">
            <h2 className="font-bold text-olive-950 dark:text-white">{locale === 'en' ? 'Register Overtime (OT)' : 'Đăng ký làm thêm giờ'}</h2>
            <label className="block text-sm font-medium">{locale === 'en' ? 'OT Date' : 'Ngày làm thêm'}<input required type="date" value={workDate} onChange={(event) => setWorkDate(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm" /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm font-medium">{locale === 'en' ? 'Start' : 'Từ giờ'}<input required type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm" /></label>
              <label className="text-sm font-medium">{locale === 'en' ? 'End' : 'Đến giờ'}<input required type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm" /></label>
            </div>
            <label className="block text-sm font-medium">{t('common.reason')}<textarea required minLength={4} value={overtimeReason} onChange={(event) => setOvertimeReason(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm" /></label>
            <button disabled={overtimeMutation.isPending} className="btn-olive-dark">{locale === 'en' ? 'Submit OT' : 'Gửi đăng ký OT'}</button>
            {overtimeMutation.isError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">Unable to submit OT request.</p>}
            <p className="text-xs text-olive-400">
              {locale === 'en' ? 'Approved OT hours are automatically included in monthly Payroll.' : 'Đơn OT sau khi được Quản lý phê duyệt sẽ tự động tính vào Bảng lương kỳ tương ứng.'}
            </p>
          </form>
        </div>
      )}

      {leaveQuery.isError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">Unable to load requests.</p>}
      {decisionMutation.isError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">Only department managers can approve pending requests.</p>}

      <section className="surface-card overflow-hidden">
        <h2 className="border-b border-olive-100 p-5 font-bold text-olive-950 dark:border-olive-700 dark:text-white">
          {isReviewer ? `${t('pagination.leaves')} (${visibleLeaves.length})` : (locale === 'en' ? 'My Leave Requests' : 'Đơn nghỉ của tôi')}
        </h2>
        {leavePager.items.map((item) => (
          <article key={item.id} className="flex flex-wrap items-center justify-between gap-4 border-b border-olive-100 p-5 last:border-0 dark:border-olive-800">
            <div>
              <b className="text-olive-950 dark:text-white">
                {isReviewer ? `${item.employeeName || item.employeeId} (${item.employeeId}) · ` : ''}
                {leaveTypeLabel[item.leaveType] ?? item.leaveType}
              </b>
              <p className="mt-1 text-xs text-olive-500 tabular-nums dark:text-olive-400">{item.startDate} – {item.endDate} · {item.leaveDays}d{item.department ? ` · ${item.department}` : ''}</p>
              <p className="mt-1 text-sm text-olive-700 dark:text-olive-200">{item.reason}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                item.status === 'approved' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : item.status === 'rejected' ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' : 'bg-olive-100 text-olive-800 dark:bg-olive-500/15 dark:text-olive-300'
              }`}>
                {statusLabel[item.status] ?? item.status}
              </span>
              {isManager && item.status === 'pending' && (
                <>
                  <button disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate({ kind: 'leave', id: item.id, decision: 'rejected' })} className="btn-outline-olive py-1.5 text-xs">{t('common.reject')}</button>
                  <button disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate({ kind: 'leave', id: item.id, decision: 'approved' })} className="btn-olive py-1.5 text-xs">{t('common.approve')}</button>
                </>
              )}
            </div>
          </article>
        ))}
        {!leaveQuery.isLoading && !visibleLeaves.length && <p className="p-6 text-sm text-olive-400">No leave requests.</p>}
        <Pagination
          currentPage={leavePager.page}
          totalPages={leavePager.totalPages}
          totalItems={leavePager.totalItems}
          pageSize={leavePager.pageSize}
          startItem={leavePager.startItem}
          endItem={leavePager.endItem}
          onPageChange={leavePager.setPage}
          onPageSizeChange={leavePager.setPageSize}
          itemLabel={t('pagination.leaves')}
        />
      </section>

      <section className="surface-card overflow-hidden">
        <h2 className="border-b border-olive-100 p-5 font-bold text-olive-950 dark:border-olive-700 dark:text-white">
          {isReviewer ? `${t('pagination.overtime')} (${visibleOvertime.length})` : (locale === 'en' ? 'My Overtime Requests' : 'Đăng ký làm thêm của tôi')}
        </h2>
        {overtimePager.items.map((item) => (
          <article key={item.id} className="flex flex-wrap items-center justify-between gap-4 border-b border-olive-100 p-5 last:border-0 dark:border-olive-800">
            <div>
              <b className="text-olive-950 dark:text-white">{isReviewer ? `${item.employeeName} (${item.employeeId}) · ` : ''}{item.workDate}</b>
              <p className="mt-1 text-xs text-olive-500 tabular-nums dark:text-olive-400">{item.startTime.slice(0, 5)} – {item.endTime.slice(0, 5)} · {item.hours}h{item.department ? ` · ${item.department}` : ''}</p>
              <p className="mt-1 text-sm text-olive-700 dark:text-olive-200">{item.reason}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                item.status === 'approved' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : item.status === 'rejected' ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' : 'bg-olive-100 text-olive-800 dark:bg-olive-500/15 dark:text-olive-300'
              }`}>
                {statusLabel[item.status] ?? item.status}
              </span>
              {isManager && item.status === 'pending' && (
                <>
                  <button disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate({ kind: 'overtime', id: item.id, decision: 'rejected' })} className="btn-outline-olive py-1.5 text-xs">{t('common.reject')}</button>
                  <button disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate({ kind: 'overtime', id: item.id, decision: 'approved' })} className="btn-olive py-1.5 text-xs">{t('common.approve')}</button>
                </>
              )}
            </div>
          </article>
        ))}
        {!overtimeQuery.isLoading && !visibleOvertime.length && <p className="p-6 text-sm text-olive-400">No overtime requests.</p>}
        <Pagination
          currentPage={overtimePager.page}
          totalPages={overtimePager.totalPages}
          totalItems={overtimePager.totalItems}
          pageSize={overtimePager.pageSize}
          startItem={overtimePager.startItem}
          endItem={overtimePager.endItem}
          onPageChange={overtimePager.setPage}
          onPageSizeChange={overtimePager.setPageSize}
          itemLabel={t('pagination.overtime')}
        />
      </section>
    </main>
  );
}
