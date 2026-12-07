import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Eye, RotateCcw, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Pagination, usePagination } from '@/components/ui/Pagination';
import api from '@/lib/axios';
import { FIXED_DEPARTMENTS } from '@/features/employees/api/employeeAdmin';
import { useAuthStore } from '@/store/useAuthStore';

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

const LEAVE_LABELS: Record<string, string> = {
  annual: 'Nghỉ phép năm',
  sick: 'Nghỉ ốm',
  personal: 'Việc riêng',
  unpaid: 'Nghỉ không lương',
};

const REQUEST_STATUS_LABELS: Record<string, string> = {
  pending: 'Chờ Manager duyệt',
  approved: 'Đã duyệt',
  rejected: 'Từ chối',
};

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
  if (preset === 'today') {
    return { startDate: serverDateIso, endDate: serverDateIso };
  }
  if (preset === '7d') {
    return { startDate: toIsoDate(y, m, d - 6), endDate: serverDateIso };
  }
  if (preset === 'this_month') {
    return { startDate: toIsoDate(y, m, 1), endDate: toIsoDate(y, m, lastDayOfMonth(y, m)) };
  }
  if (preset === 'last_month') {
    const dt = new Date(Date.UTC(y, m - 2, 1));
    const ly = dt.getUTCFullYear();
    const lm = dt.getUTCMonth() + 1;
    return { startDate: toIsoDate(ly, lm, 1), endDate: toIsoDate(ly, lm, lastDayOfMonth(ly, lm)) };
  }
  // last_2_months: from 1st of (month - 2) to end of (month - 1)
  const dtStart = new Date(Date.UTC(y, m - 3, 1));
  const dtEnd = new Date(Date.UTC(y, m - 1, 0));
  return {
    startDate: toIsoDate(dtStart.getUTCFullYear(), dtStart.getUTCMonth() + 1, 1),
    endDate: toIsoDate(dtEnd.getUTCFullYear(), dtEnd.getUTCMonth() + 1, dtEnd.getUTCDate()),
  };
}

function formatServerTimeFallback(value: string | null): string {
  if (!value) return '—';
  // Fixed Asia/Ho_Chi_Minh fallback (never browser local timezone)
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
  const isHr = user?.role === 'hr';
  const isManager = user?.role === 'manager';
  const isReviewer = isHr || isManager;
  const client = useQueryClient();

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

  const apiError = records.error as { response?: { status?: number; data?: { detail?: string } } } | null;
  const loadErrorMessage = apiError?.response?.status === 401
    ? 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để xem dữ liệu chấm công.'
    : apiError?.response?.status === 403
      ? 'Tài khoản hiện tại không có quyền xem bảng chấm công này.'
      : apiError?.response?.data?.detail ?? 'Không thể tải lịch sử chấm công. Hãy kiểm tra backend và thử tải lại.';

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to="/" className="text-sm text-indigo-700">← AI CompHub</Link>
          <h1 className="mt-3 text-2xl font-bold">
            {isHr ? 'Báo cáo công toàn công ty' : isManager ? 'Chấm công nhóm' : 'Chấm công & thời gian làm việc'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {isHr
              ? 'Chế độ chỉ xem (Read-only) tổng hợp chấm công, nghỉ phép và OT đã duyệt phục vụ đối chiếu tính lương. Quyền phê duyệt thuộc về Quản lý phòng ban.'
              : 'Giờ chấm công được chuẩn hóa trực tiếp từ máy chủ theo múi giờ Việt Nam (UTC+7).'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!isHr && (
            <Link to="/leave" className="rounded-lg border px-3 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50">
              {isManager ? 'Duyệt nghỉ phép & OT' : 'Nghỉ phép & OT'}
            </Link>
          )}
          {isHr && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">
              <Eye size={14} /> Chỉ xem (Read-only)
            </span>
          )}
        </div>
      </header>

      {isHr && (
        <div className="flex flex-wrap gap-1.5 rounded-2xl border bg-white p-1.5 shadow-sm">
          {(
            [
              ['attendance', 'Bảng chấm công'],
              ['leave', 'Tổng hợp nghỉ phép'],
              ['overtime', 'Tổng hợp làm thêm giờ (OT)'],
            ] as const
          ).map(([tabKey, label]) => (
            <button
              key={tabKey}
              type="button"
              onClick={() => setHrTab(tabKey)}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                hrTab === tabKey ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {canTrack && (
        <section className="rounded-2xl border bg-white p-5">
          <p className="text-sm text-slate-600">
            Hôm nay (giờ máy chủ UTC+7) · <b>{serverToday ? formatServerDateFallback(serverToday) : '…'}</b>
            {serverTimeQuery.data?.serverTime ? ` · ${serverTimeQuery.data.serverTime}` : ''}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button disabled={!!todayRecord || checkIn.isPending} onClick={() => checkIn.mutate()} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {todayRecord ? `Đã vào lúc ${todayRecord.checkInDisplay || formatServerTimeFallback(todayRecord.checkIn)}` : 'Chấm công vào'}
            </button>
            <button disabled={!todayRecord || !!todayRecord.checkOut || checkOut.isPending} onClick={() => checkOut.mutate()} className="rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50">
              {todayRecord?.checkOut ? `Đã ra lúc ${todayRecord.checkOutDisplay || formatServerTimeFallback(todayRecord.checkOut)}` : 'Chấm công ra'}
            </button>
          </div>
        </section>
      )}

      {(!isHr || hrTab === 'attendance') && (
        <>
          <section className="space-y-4 rounded-2xl border bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <Calendar size={16} className="text-indigo-600" />
                <span>Bộ lọc chấm công (theo ngày máy chủ UTC+7)</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['today', 'Hôm nay'],
                    ['7d', '7 ngày qua'],
                    ['this_month', 'Tháng này'],
                    ['last_month', 'Tháng trước'],
                    ['last_2_months', '2 kỳ gần nhất'],
                    ['all', 'Tất cả'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyPreset(key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      preset === key
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <label className="text-xs font-medium text-slate-600">
                Từ ngày
                <input type="date" value={startDate} onChange={(e) => { setPreset('custom'); setStartDate(e.target.value); }} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm text-slate-900" />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Đến ngày
                <input type="date" value={endDate} min={startDate || undefined} onChange={(e) => { setPreset('custom'); setEndDate(e.target.value); }} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm text-slate-900" />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Trạng thái
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900">
                  <option value="">Tất cả trạng thái</option>
                  <option value="present">Có mặt (đúng giờ)</option>
                  <option value="late">Đi muộn</option>
                </select>
              </label>
              {isHr && (
                <label className="text-xs font-medium text-slate-600">
                  Phòng ban
                  <select value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)} className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900">
                    <option value="">Tất cả 4 phòng ban</option>
                    {FIXED_DEPARTMENTS.map((dept) => <option key={dept} value={dept}>{dept}</option>)}
                  </select>
                </label>
              )}
              {isReviewer && (
                <label className="text-xs font-medium text-slate-600">
                  Tìm nhân viên
                  <div className="relative mt-1">
                    <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input type="text" placeholder="Tên hoặc Mã NV…" value={searchText} onChange={(e) => setSearchText(e.target.value)} className="w-full rounded-lg border py-2 pl-8 pr-3 text-sm text-slate-900" />
                  </div>
                </label>
              )}
              <div className="flex items-end">
                <button type="button" onClick={resetFilters} className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                  <RotateCcw size={14} /> Xóa lọc
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 border-t pt-3 text-xs text-slate-600">
              <span>Hiển thị: <b className="text-slate-900">{filteredRecords.length}</b> lượt chấm công</span>
              <span>·</span>
              <span>Có mặt đúng giờ: <b className="text-emerald-700">{presentCount}</b></span>
              <span>·</span>
              <span>Đi muộn: <b className="text-amber-700">{lateCount}</b></span>
              <span>·</span>
              <span>Múi giờ chuẩn: <b>Asia/Ho_Chi_Minh (UTC+7)</b></span>
            </div>
          </section>

          {records.isError && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-rose-50 p-4 text-rose-700">
              <span>{loadErrorMessage}</span>
              <button onClick={() => records.refetch()} className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-sm font-semibold">Tải lại</button>
            </div>
          )}

          <section className="overflow-hidden rounded-2xl border bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b p-5">
              <h2 className="font-semibold">{isHr ? 'Chi tiết chấm công toàn công ty' : isManager ? 'Bảng chấm công phòng ban' : 'Lịch sử chấm công của tôi'}</h2>
              {(startDate || endDate) && <span className="text-xs text-slate-500">Khoảng lọc: {startDate || '…'} → {endDate || '…'}</span>}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    {isReviewer && <th className="p-4">Nhân viên</th>}
                    {isHr && <th className="p-4">Phòng ban</th>}
                    <th className="p-4">Ngày</th>
                    <th className="p-4">Giờ vào (UTC+7)</th>
                    <th className="p-4">Giờ ra (UTC+7)</th>
                    <th className="p-4">Tổng giờ</th>
                    <th className="p-4">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {attendancePager.items.map((record) => (
                    <tr key={record.id}>
                      {isReviewer && (
                        <td className="p-4">
                          <div className="font-medium">{record.employeeName}</div>
                          <small className="block text-slate-500">{record.employeeId}</small>
                        </td>
                      )}
                      {isHr && <td className="p-4 text-slate-600">{record.department ?? '—'}</td>}
                      <td className="p-4">{record.attendanceDateDisplay || formatServerDateFallback(record.attendanceDate)}</td>
                      <td className="p-4 font-mono">{record.checkInDisplay || formatServerTimeFallback(record.checkIn)}</td>
                      <td className="p-4 font-mono">{record.checkOutDisplay || (record.checkOut ? formatServerTimeFallback(record.checkOut) : '—')}</td>
                      <td className="p-4 text-slate-600">{record.workedHours != null ? `${record.workedHours.toFixed(1)}h` : '—'}</td>
                      <td className="p-4">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          record.status === 'present'
                            ? 'bg-emerald-50 text-emerald-700'
                            : record.status === 'late'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-slate-100 text-slate-700'
                        }`}>
                          {record.status === 'present' ? 'Có mặt' : record.status === 'late' ? 'Đi muộn' : record.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {records.isLoading && <p className="p-8 text-center text-sm text-slate-500">Đang tải dữ liệu chấm công…</p>}
            {!records.isLoading && !filteredRecords.length && (
              <p className="p-8 text-center text-sm text-slate-500">Không có dữ liệu chấm công trong khoảng thời gian đã chọn.</p>
            )}
            <Pagination
              currentPage={attendancePager.page}
              totalPages={attendancePager.totalPages}
              totalItems={attendancePager.totalItems}
              pageSize={attendancePager.pageSize}
              startItem={attendancePager.startItem}
              endItem={attendancePager.endItem}
              onPageChange={attendancePager.setPage}
              onPageSizeChange={attendancePager.setPageSize}
              itemLabel="lượt chấm công"
            />
          </section>
        </>
      )}

      {isHr && hrTab === 'leave' && (
        <section className="overflow-hidden rounded-2xl border bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b p-5">
            <div>
              <h2 className="font-semibold">Báo cáo đơn nghỉ phép toàn công ty (Chỉ xem)</h2>
              <p className="text-xs text-slate-500">Quản lý phòng ban chịu trách nhiệm phê duyệt đơn nghỉ phép.</p>
            </div>
            <select value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)} className="rounded-lg border bg-white px-3 py-2 text-sm">
              <option value="">Tất cả 4 phòng ban</option>
              {FIXED_DEPARTMENTS.map((dept) => <option key={dept} value={dept}>{dept}</option>)}
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="p-4">Nhân viên</th>
                  <th className="p-4">Phòng ban</th>
                  <th className="p-4">Loại nghỉ</th>
                  <th className="p-4">Thời gian</th>
                  <th className="p-4">Số ngày</th>
                  <th className="p-4">Lý do</th>
                  <th className="p-4">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {hrLeavePager.items.map((item) => (
                  <tr key={item.id}>
                    <td className="p-4"><b>{item.employeeName || item.employeeId}</b><small className="block text-slate-500">{item.employeeId}</small></td>
                    <td className="p-4">{item.department ?? '—'}</td>
                    <td className="p-4">{LEAVE_LABELS[item.leaveType] ?? item.leaveType}</td>
                    <td className="p-4">{formatServerDateFallback(item.startDate)} – {formatServerDateFallback(item.endDate)}</td>
                    <td className="p-4">{item.leaveDays} ngày</td>
                    <td className="p-4 text-slate-600">{item.reason}</td>
                    <td className="p-4">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        item.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : item.status === 'rejected' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-800'
                      }`}>
                        {REQUEST_STATUS_LABELS[item.status] ?? item.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!hrLeaveQuery.isLoading && !(hrLeaveQuery.data?.length) && <p className="p-8 text-center text-sm text-slate-500">Chưa có đơn nghỉ phép nào.</p>}
          <Pagination
            currentPage={hrLeavePager.page}
            totalPages={hrLeavePager.totalPages}
            totalItems={hrLeavePager.totalItems}
            pageSize={hrLeavePager.pageSize}
            startItem={hrLeavePager.startItem}
            endItem={hrLeavePager.endItem}
            onPageChange={hrLeavePager.setPage}
            onPageSizeChange={hrLeavePager.setPageSize}
            itemLabel="đơn nghỉ phép"
          />
        </section>
      )}

      {isHr && hrTab === 'overtime' && (
        <section className="overflow-hidden rounded-2xl border bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b p-5">
            <div>
              <h2 className="font-semibold">Báo cáo làm thêm giờ (OT) toàn công ty (Chỉ xem)</h2>
              <p className="text-xs text-slate-500">Các đơn OT đã được Manager duyệt sẽ tự động tính vào Bảng lương.</p>
            </div>
            <select value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)} className="rounded-lg border bg-white px-3 py-2 text-sm">
              <option value="">Tất cả 4 phòng ban</option>
              {FIXED_DEPARTMENTS.map((dept) => <option key={dept} value={dept}>{dept}</option>)}
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="p-4">Nhân viên</th>
                  <th className="p-4">Phòng ban</th>
                  <th className="p-4">Ngày OT</th>
                  <th className="p-4">Khung giờ</th>
                  <th className="p-4">Số giờ</th>
                  <th className="p-4">Lý do</th>
                  <th className="p-4">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {hrOvertimePager.items.map((item) => (
                  <tr key={item.id}>
                    <td className="p-4"><b>{item.employeeName}</b><small className="block text-slate-500">{item.employeeId}</small></td>
                    <td className="p-4">{item.department ?? '—'}</td>
                    <td className="p-4">{formatServerDateFallback(item.workDate)}</td>
                    <td className="p-4 font-mono">{item.startTime.slice(0, 5)} – {item.endTime.slice(0, 5)}</td>
                    <td className="p-4 font-semibold">{item.hours}h</td>
                    <td className="p-4 text-slate-600">{item.reason}</td>
                    <td className="p-4">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        item.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : item.status === 'rejected' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-800'
                      }`}>
                        {REQUEST_STATUS_LABELS[item.status] ?? item.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!hrOvertimeQuery.isLoading && !(hrOvertimeQuery.data?.length) && <p className="p-8 text-center text-sm text-slate-500">Chưa có đăng ký làm thêm giờ nào.</p>}
          <Pagination
            currentPage={hrOvertimePager.page}
            totalPages={hrOvertimePager.totalPages}
            totalItems={hrOvertimePager.totalItems}
            pageSize={hrOvertimePager.pageSize}
            startItem={hrOvertimePager.startItem}
            endItem={hrOvertimePager.endItem}
            onPageChange={hrOvertimePager.setPage}
            onPageSizeChange={hrOvertimePager.setPageSize}
            itemLabel="đăng ký OT"
          />
        </section>
      )}
    </main>
  );
}
