import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Eye, RotateCcw, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Pagination, usePagination } from '@/components/ui/Pagination';
import api from '@/lib/axios';
import { FIXED_DEPARTMENTS } from '@/features/employees/api/employeeAdmin';
import { useAuthStore } from '@/store/useAuthStore';
import { useTranslation } from '@/store/useLocaleStore';

interface AttendanceRecord {
  id: string;
  employeeId?: string;
  employeeName?: string | null;
  department?: string | null;
  attendanceDate: string;
  attendanceDateDisplay?: string | null;
  checkIn: string;
  checkInDisplay?: string | null;
  checkOut: string | null;
  checkOutDisplay?: string | null;
  workedHours?: number | null;
  timezone?: string;
  status: string;
}

interface LeaveRow {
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

interface OvertimeRow {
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

interface ServerTime {
  serverDate: string;
  serverTime: string;
  timezone: string;
}

type DatePreset = 'all' | 'today' | '7d' | 'this_month' | 'last_month' | 'last_2_months' | 'custom';
type HrTab = 'attendance' | 'leave' | 'overtime';

function parseIsoParts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number);
  return [y, m, d];
}

function toIsoDate(year: number, month1Based: number, day: number): string {
  const dt = new Date(Date.UTC(year, month1Based - 1, day));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function lastDayOfMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function getPresetRangeFromServerDate(
  preset: Exclude<DatePreset, 'custom'>,
  serverDateIso: string,
): { startDate: string; endDate: string } {
  if (!serverDateIso || preset === 'all') return { startDate: '', endDate: '' };
  const [y, m, d] = parseIsoParts(serverDateIso);
  if (preset === 'today') return { startDate: serverDateIso, endDate: serverDateIso };
  if (preset === '7d') return { startDate: toIsoDate(y, m, d - 6), endDate: serverDateIso };
  if (preset === 'this_month') return { startDate: toIsoDate(y, m, 1), endDate: toIsoDate(y, m, lastDayOfMonth(y, m)) };
  if (preset === 'last_month') {
    const dt = new Date(Date.UTC(y, m - 2, 1));
    const ly = dt.getUTCFullYear();
    const lm = dt.getUTCMonth() + 1;
    return { startDate: toIsoDate(ly, lm, 1), endDate: toIsoDate(ly, lm, lastDayOfMonth(ly, lm)) };
  }
  const dtStart = new Date(Date.UTC(y, m - 3, 1));
  const dtEnd = new Date(Date.UTC(y, m - 1, 0));
  return {
    startDate: toIsoDate(dtStart.getUTCFullYear(), dtStart.getUTCMonth() + 1, 1),
    endDate: toIsoDate(dtEnd.getUTCFullYear(), dtEnd.getUTCMonth() + 1, dtEnd.getUTCDate()),
  };
}

function formatServerTimeFallback(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  });
}

function formatServerDateFallback(iso: string): string {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

export default function TimekeepingPage() {
  const user = useAuthStore((state) => state.user);
  const { t, locale } = useTranslation();
  const isHr = user?.role === 'hr';
  const isManager = user?.role === 'manager';
  const isReviewer = isHr || isManager;
  const client = useQueryClient();

  const LEAVE_LABELS: Record<string, string> = {
    annual: t('leave.annual'),
    sick: t('leave.sick'),
    personal: t('leave.personal'),
    unpaid: t('leave.unpaid'),
  };
  const REQUEST_STATUS_LABELS: Record<string, string> = {
    pending: t('status.pendingManager'),
    approved: t('status.approved'),
    rejected: t('status.rejected'),
  };

  const [hrTab, setHrTab] = useState<HrTab>('attendance');
  const [preset, setPreset] = useState<DatePreset>(isReviewer ? 'last_2_months' : 'all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [departmentFilter, setDepartmentFilter] = useState<string>('');
  const [searchText, setSearchText] = useState('');
  const [presetInitialized, setPresetInitialized] = useState(false);

  const serverTimeQuery = useQuery({
    queryKey: ['attendance', 'server-time'],
    queryFn: async () => (await api.get<ServerTime>('/attendance/server-time')).data,
    staleTime: 60_000,
  });

  const serverToday = serverTimeQuery.data?.serverDate ?? '';

  useEffect(() => {
    if (!serverToday || presetInitialized) return;
    if (isReviewer) {
      const range = getPresetRangeFromServerDate('last_2_months', serverToday);
      setStartDate(range.startDate);
      setEndDate(range.endDate);
    }
    setPresetInitialized(true);
  }, [serverToday, presetInitialized, isReviewer]);

  const applyPreset = (nextPreset: Exclude<DatePreset, 'custom'>) => {
    setPreset(nextPreset);
    const range = getPresetRangeFromServerDate(nextPreset, serverToday);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const resetFilters = () => {
    setPreset('all');
    setStartDate('');
    setEndDate('');
    setStatusFilter('');
    setDepartmentFilter('');
    setSearchText('');
  };

  const records = useQuery({
    queryKey: ['attendance', isReviewer ? 'team' : 'me', startDate, endDate, statusFilter, departmentFilter],
    queryFn: async () => {
      const params: Record<string, string> = {};
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;
      if (statusFilter) params.status = statusFilter;
      if (isHr && departmentFilter) params.department = departmentFilter;
      return (await api.get<AttendanceRecord[]>(isReviewer ? '/attendance/team' : '/attendance/me', { params })).data;
    },
  });

  const hrLeaveQuery = useQuery({
    queryKey: ['hr-report', 'leave', departmentFilter],
    queryFn: async () => {
      const params: Record<string, string> = {};
      if (departmentFilter) params.department = departmentFilter;
      return (await api.get<LeaveRow[]>('/leave/requests', { params })).data;
    },
    enabled: isHr && hrTab === 'leave',
  });

  const hrOvertimeQuery = useQuery({
    queryKey: ['hr-report', 'overtime', departmentFilter],
    queryFn: async () => {
      const params: Record<string, string> = {};
      if (departmentFilter) params.department = departmentFilter;
      return (await api.get<OvertimeRow[]>('/overtime/requests', { params })).data;
    },
    enabled: isHr && hrTab === 'overtime',
  });

  const checkIn = useMutation({
    mutationFn: async () => (await api.post('/attendance/check-in')).data,
    onSuccess: () => client.invalidateQueries({ queryKey: ['attendance'] }),
    onError: (error: any) => {
      if (error.response?.status === 409) client.invalidateQueries({ queryKey: ['attendance'] });
    },
  });
  const checkOut = useMutation({
    mutationFn: async () => (await api.post('/attendance/check-out')).data,
    onSuccess: () => client.invalidateQueries({ queryKey: ['attendance'] }),
    onError: (error: any) => {
      if (error.response?.status === 409) client.invalidateQueries({ queryKey: ['attendance'] });
    },
  });

  const todayRecord = serverToday
    ? records.data?.find(
      (record) => record.attendanceDate === serverToday && (!record.employeeId || record.employeeId === user?.employeeId),
    )
    : undefined;
  const canTrack = user?.role === 'employee';

  const filteredRecords = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return (records.data ?? []).filter((r) => {
      if (!q) return true;
      return (r.employeeName ?? '').toLowerCase().includes(q) || (r.employeeId ?? '').toLowerCase().includes(q);
    });
  }, [records.data, searchText]);

  const presentCount = filteredRecords.filter((r) => r.status === 'present').length;
  const lateCount = filteredRecords.filter((r) => r.status === 'late').length;

  const attendancePager = usePagination(filteredRecords, 10);
  const hrLeavePager = usePagination(hrLeaveQuery.data ?? [], 10);
  const hrOvertimePager = usePagination(hrOvertimeQuery.data ?? [], 10);

  useEffect(() => {
    attendancePager.resetPage();
  }, [startDate, endDate, statusFilter, departmentFilter, searchText]);

  useEffect(() => {
    hrLeavePager.resetPage();
    hrOvertimePager.resetPage();
  }, [departmentFilter, hrTab]);

  return (
    <main className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to="/" className="text-xs font-semibold text-olive-700 hover:underline dark:text-olive-300">{t('common.backHome')}</Link>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-olive-950 dark:text-white">
            {isHr ? t('timekeeping.hrTitle') : isManager ? t('timekeeping.mgrTitle') : t('timekeeping.empTitle')}
          </h1>
          <p className="mt-1 text-sm text-olive-500 dark:text-olive-400">
            {isHr
              ? (locale === 'en' ? 'Read-only workforce report consolidating attendance, leave, and approved OT.' : 'Chế độ chỉ xem (Read-only) tổng hợp chấm công, nghỉ phép và OT đã duyệt phục vụ đối chiếu tính lương.')
              : (locale === 'en' ? 'Attendance timestamps are standardized on the server in Vietnam time (UTC+7).' : 'Giờ chấm công được chuẩn hóa trực tiếp từ máy chủ theo múi giờ Việt Nam (UTC+7).')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!isHr && (
            <Link to="/leave" className="btn-outline-olive text-xs">
              {isManager ? t('nav.approveLeave') : t('nav.leave')}
            </Link>
          )}
          {isHr && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-olive-200 bg-olive-100 px-3 py-1.5 text-xs font-semibold text-olive-700 dark:border-olive-700 dark:bg-olive-800 dark:text-olive-300">
              <Eye size={14} /> {t('common.viewOnly')}
            </span>
          )}
        </div>
      </header>

      {isHr && (
        <div className="surface-card flex flex-wrap gap-1.5 p-1.5">
          {(
            [
              ['attendance', t('timekeeping.tabAttendance')],
              ['leave', t('timekeeping.tabLeave')],
              ['overtime', t('timekeeping.tabOvertime')],
            ] as const
          ).map(([tabKey, label]) => (
            <button
              key={tabKey}
              type="button"
              onClick={() => setHrTab(tabKey)}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                hrTab === tabKey
                  ? 'bg-olive-900 text-olive-300 shadow-sm dark:bg-olive-500 dark:text-olive-950'
                  : 'text-olive-500 hover:bg-olive-50 dark:text-olive-400 dark:hover:bg-olive-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {canTrack && (
        <section className="olive-spotlight p-5">
          <p className="text-sm text-olive-300 tabular-nums">
            {locale === 'en' ? 'Server time (UTC+7)' : 'Hôm nay (giờ máy chủ UTC+7)'} · <b className="text-white">{serverToday ? formatServerDateFallback(serverToday) : '…'}</b>
            {serverTimeQuery.data?.serverTime ? <span className="ml-2 font-bold text-olive-300">{serverTimeQuery.data.serverTime}</span> : ''}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button disabled={!!todayRecord || checkIn.isPending} onClick={() => checkIn.mutate()} className="btn-olive">
              {todayRecord ? `${t('timekeeping.checkIn')}: ${todayRecord.checkInDisplay || formatServerTimeFallback(todayRecord.checkIn)}` : t('timekeeping.checkIn')}
            </button>
            <button disabled={!todayRecord || !!todayRecord.checkOut || checkOut.isPending} onClick={() => checkOut.mutate()} className="rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/20 disabled:opacity-40">
              {todayRecord?.checkOut ? `${t('timekeeping.checkOut')}: ${todayRecord.checkOutDisplay || formatServerTimeFallback(todayRecord.checkOut)}` : t('timekeeping.checkOut')}
            </button>
          </div>
        </section>
      )}

      {(!isHr || hrTab === 'attendance') && (
        <>
          <section className="surface-card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-olive-900 dark:text-white">
                <Calendar size={16} className="text-olive-600 dark:text-olive-300" />
                <span>{locale === 'en' ? 'Attendance Filters (Server UTC+7)' : 'Bộ lọc chấm công (theo ngày máy chủ UTC+7)'}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['today', locale === 'en' ? 'Today' : 'Hôm nay'],
                    ['7d', locale === 'en' ? 'Last 7d' : '7 ngày qua'],
                    ['this_month', locale === 'en' ? 'This month' : 'Tháng này'],
                    ['last_month', locale === 'en' ? 'Last month' : 'Tháng trước'],
                    ['last_2_months', locale === 'en' ? 'Last 2 periods' : '2 kỳ gần nhất'],
                    ['all', t('common.all')],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyPreset(key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      preset === key
                        ? 'bg-olive-900 text-olive-300 shadow-sm dark:bg-olive-500 dark:text-olive-950'
                        : 'border border-olive-200 bg-olive-50 text-olive-600 hover:border-olive-300 dark:border-olive-700 dark:bg-olive-900 dark:text-olive-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <label className="text-xs font-semibold text-olive-500 dark:text-olive-400">
                {locale === 'en' ? 'From' : 'Từ ngày'}
                <input type="date" value={startDate} onChange={(e) => { setPreset('custom'); setStartDate(e.target.value); }} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" />
              </label>
              <label className="text-xs font-semibold text-olive-500 dark:text-olive-400">
                {locale === 'en' ? 'To' : 'Đến ngày'}
                <input type="date" value={endDate} min={startDate || undefined} onChange={(e) => { setPreset('custom'); setEndDate(e.target.value); }} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" />
              </label>
              <label className="text-xs font-semibold text-olive-500 dark:text-olive-400">
                {t('common.status')}
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm">
                  <option value="">{t('common.all')}</option>
                  <option value="present">{t('status.present')}</option>
                  <option value="late">{t('status.late')}</option>
                </select>
              </label>
              {isHr && (
                <label className="text-xs font-semibold text-olive-500 dark:text-olive-400">
                  {t('common.department')}
                  <select value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm">
                    <option value="">{t('common.all')}</option>
                    {FIXED_DEPARTMENTS.map((dept) => <option key={dept} value={dept}>{dept}</option>)}
                  </select>
                </label>
              )}
              {isReviewer && (
                <label className="text-xs font-semibold text-olive-500 dark:text-olive-400">
                  {t('common.search')}
                  <div className="relative mt-1">
                    <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-olive-400" />
                    <input type="text" placeholder="Name / ID…" value={searchText} onChange={(e) => setSearchText(e.target.value)} className="w-full rounded-xl border py-2 pl-8 pr-3 text-sm" />
                  </div>
                </label>
              )}
              <div className="flex items-end">
                <button type="button" onClick={resetFilters} className="btn-outline-olive w-full">
                  <RotateCcw size={14} /> {t('common.clearFilter')}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 border-t border-olive-100 pt-3 text-xs text-olive-500 tabular-nums dark:border-olive-800 dark:text-olive-400">
              <span>Total: <b className="text-olive-950 dark:text-white">{filteredRecords.length}</b></span>
              <span>·</span>
              <span>{t('status.present')}: <b className="text-emerald-600 dark:text-emerald-400">{presentCount}</b></span>
              <span>·</span>
              <span>{t('status.late')}: <b className="text-olive-700 dark:text-olive-300">{lateCount}</b></span>
              <span>·</span>
              <span>TZ: <b>Asia/Ho_Chi_Minh (UTC+7)</b></span>
            </div>
          </section>

          {records.isError && (
            <div role="alert" className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
              <span>Unable to load attendance records.</span>
              <button onClick={() => records.refetch()} className="btn-outline-olive py-1 text-xs">{t('common.reload')}</button>
            </div>
          )}

          <section className="surface-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="table-head-olive">
                  <tr>
                    {isReviewer && <th className="p-4">{t('common.employee')}</th>}
                    {isHr && <th className="p-4">{t('common.department')}</th>}
                    <th className="p-4">{locale === 'en' ? 'Date' : 'Ngày'}</th>
                    <th className="p-4">{locale === 'en' ? 'Check-in (UTC+7)' : 'Giờ vào (UTC+7)'}</th>
                    <th className="p-4">{locale === 'en' ? 'Check-out (UTC+7)' : 'Giờ ra (UTC+7)'}</th>
                    <th className="p-4">{locale === 'en' ? 'Hours' : 'Tổng giờ'}</th>
                    <th className="p-4">{t('common.status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-olive-100 dark:divide-olive-800">
                  {attendancePager.items.map((record) => (
                    <tr key={record.id} className="transition-colors hover:bg-olive-50/70 dark:hover:bg-olive-800/40">
                      {isReviewer && (
                        <td className="p-4">
                          <div className="font-semibold text-olive-950 dark:text-white">{record.employeeName}</div>
                          <small className="block text-olive-400">{record.employeeId}</small>
                        </td>
                      )}
                      {isHr && <td className="p-4 text-olive-500 dark:text-olive-400">{record.department ?? '—'}</td>}
                      <td className="p-4 tabular-nums">{record.attendanceDateDisplay || formatServerDateFallback(record.attendanceDate)}</td>
                      <td className="p-4 font-mono tabular-nums">{record.checkInDisplay || formatServerTimeFallback(record.checkIn)}</td>
                      <td className="p-4 font-mono tabular-nums">{record.checkOutDisplay || (record.checkOut ? formatServerTimeFallback(record.checkOut) : '—')}</td>
                      <td className="p-4 font-semibold tabular-nums text-olive-700 dark:text-olive-300">{record.workedHours != null ? `${record.workedHours.toFixed(1)}h` : '—'}</td>
                      <td className="p-4">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          record.status === 'present'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                            : record.status === 'late'
                              ? 'bg-olive-100 text-olive-800 dark:bg-olive-500/15 dark:text-olive-300'
                              : 'bg-olive-100 text-olive-600 dark:bg-olive-800 dark:text-olive-300'
                        }`}>
                          {record.status === 'present' ? t('status.present') : record.status === 'late' ? t('status.late') : record.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {records.isLoading && <p className="p-8 text-center text-sm text-olive-400">{t('common.loading')}</p>}
            {!records.isLoading && !filteredRecords.length && <p className="p-8 text-center text-sm text-olive-400">No attendance records.</p>}
            <Pagination
              currentPage={attendancePager.page}
              totalPages={attendancePager.totalPages}
              totalItems={attendancePager.totalItems}
              pageSize={attendancePager.pageSize}
              startItem={attendancePager.startItem}
              endItem={attendancePager.endItem}
              onPageChange={attendancePager.setPage}
              onPageSizeChange={attendancePager.setPageSize}
              itemLabel={t('pagination.attendance')}
            />
          </section>
        </>
      )}

      {isHr && hrTab === 'leave' && (
        <section className="surface-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-olive-100 p-5 dark:border-olive-700">
            <h2 className="font-bold text-olive-950 dark:text-white">{t('timekeeping.tabLeave')} ({t('common.viewOnly')})</h2>
            <select value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)} className="rounded-xl border px-3 py-2 text-sm">
              <option value="">{t('common.all')}</option>
              {FIXED_DEPARTMENTS.map((dept) => <option key={dept} value={dept}>{dept}</option>)}
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="table-head-olive">
                <tr>
                  <th className="p-4">{t('common.employee')}</th>
                  <th className="p-4">{t('common.department')}</th>
                  <th className="p-4">{locale === 'en' ? 'Type' : 'Loại nghỉ'}</th>
                  <th className="p-4">{locale === 'en' ? 'Dates' : 'Thời gian'}</th>
                  <th className="p-4">{locale === 'en' ? 'Days' : 'Số ngày'}</th>
                  <th className="p-4">{t('common.reason')}</th>
                  <th className="p-4">{t('common.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-100 dark:divide-olive-800">
                {hrLeavePager.items.map((item) => (
                  <tr key={item.id} className="transition-colors hover:bg-olive-50/70 dark:hover:bg-olive-800/40">
                    <td className="p-4"><b>{item.employeeName || item.employeeId}</b><small className="block text-olive-400">{item.employeeId}</small></td>
                    <td className="p-4">{item.department ?? '—'}</td>
                    <td className="p-4">{LEAVE_LABELS[item.leaveType] ?? item.leaveType}</td>
                    <td className="p-4 tabular-nums">{formatServerDateFallback(item.startDate)} – {formatServerDateFallback(item.endDate)}</td>
                    <td className="p-4 tabular-nums">{item.leaveDays}</td>
                    <td className="p-4 text-olive-500 dark:text-olive-400">{item.reason}</td>
                    <td className="p-4">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        item.status === 'approved' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : item.status === 'rejected' ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' : 'bg-olive-100 text-olive-800 dark:bg-olive-500/15 dark:text-olive-300'
                      }`}>
                        {REQUEST_STATUS_LABELS[item.status] ?? item.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!hrLeaveQuery.isLoading && !(hrLeaveQuery.data?.length) && <p className="p-8 text-center text-sm text-olive-400">No leave requests.</p>}
          <Pagination
            currentPage={hrLeavePager.page}
            totalPages={hrLeavePager.totalPages}
            totalItems={hrLeavePager.totalItems}
            pageSize={hrLeavePager.pageSize}
            startItem={hrLeavePager.startItem}
            endItem={hrLeavePager.endItem}
            onPageChange={hrLeavePager.setPage}
            onPageSizeChange={hrLeavePager.setPageSize}
            itemLabel={t('pagination.leaves')}
          />
        </section>
      )}

      {isHr && hrTab === 'overtime' && (
        <section className="surface-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-olive-100 p-5 dark:border-olive-700">
            <h2 className="font-bold text-olive-950 dark:text-white">{t('timekeeping.tabOvertime')} ({t('common.viewOnly')})</h2>
            <select value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)} className="rounded-xl border px-3 py-2 text-sm">
              <option value="">{t('common.all')}</option>
              {FIXED_DEPARTMENTS.map((dept) => <option key={dept} value={dept}>{dept}</option>)}
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="table-head-olive">
                <tr>
                  <th className="p-4">{t('common.employee')}</th>
                  <th className="p-4">{t('common.department')}</th>
                  <th className="p-4">{locale === 'en' ? 'Date' : 'Ngày OT'}</th>
                  <th className="p-4">{locale === 'en' ? 'Hours' : 'Khung giờ'}</th>
                  <th className="p-4">{locale === 'en' ? 'Total' : 'Số giờ'}</th>
                  <th className="p-4">{t('common.reason')}</th>
                  <th className="p-4">{t('common.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-100 dark:divide-olive-800">
                {hrOvertimePager.items.map((item) => (
                  <tr key={item.id} className="transition-colors hover:bg-olive-50/70 dark:hover:bg-olive-800/40">
                    <td className="p-4"><b>{item.employeeName}</b><small className="block text-olive-400">{item.employeeId}</small></td>
                    <td className="p-4">{item.department ?? '—'}</td>
                    <td className="p-4 tabular-nums">{formatServerDateFallback(item.workDate)}</td>
                    <td className="p-4 font-mono tabular-nums">{item.startTime.slice(0, 5)} – {item.endTime.slice(0, 5)}</td>
                    <td className="p-4 font-bold tabular-nums text-olive-700 dark:text-olive-300">{item.hours}h</td>
                    <td className="p-4 text-olive-500 dark:text-olive-400">{item.reason}</td>
                    <td className="p-4">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        item.status === 'approved' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : item.status === 'rejected' ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' : 'bg-olive-100 text-olive-800 dark:bg-olive-500/15 dark:text-olive-300'
                      }`}>
                        {REQUEST_STATUS_LABELS[item.status] ?? item.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!hrOvertimeQuery.isLoading && !(hrOvertimeQuery.data?.length) && <p className="p-8 text-center text-sm text-olive-400">No overtime requests.</p>}
          <Pagination
            currentPage={hrOvertimePager.page}
            totalPages={hrOvertimePager.totalPages}
            totalItems={hrOvertimePager.totalItems}
            pageSize={hrOvertimePager.pageSize}
            startItem={hrOvertimePager.startItem}
            endItem={hrOvertimePager.endItem}
            onPageChange={hrOvertimePager.setPage}
            onPageSizeChange={hrOvertimePager.setPageSize}
            itemLabel={t('pagination.overtime')}
          />
        </section>
      )}
    </main>
  );
}
