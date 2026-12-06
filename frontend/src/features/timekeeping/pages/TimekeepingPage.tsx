import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Search, RotateCcw } from 'lucide-react';
import { Link } from 'react-router-dom';
import api from '@/lib/axios';
import { useAuthStore } from '@/store/useAuthStore';

interface AttendanceRecord {
  id: string;
  employeeId?: string;
  employeeName?: string | null;
  attendanceDate: string;
  checkIn: string;
  checkOut: string | null;
  status: string;
}

type DatePreset = 'all' | 'today' | '7d' | 'this_month' | 'last_month' | 'last_2_months' | 'custom';

const dateTime = (value: string | null) =>
  value ? new Date(value).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '—';

const formatIsoDate = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });

function computeWorkedHours(checkIn: string, checkOut: string | null): string {
  if (!checkOut) return '—';
  const ms = new Date(checkOut).getTime() - new Date(checkIn).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  return `${(ms / 3_600_000).toFixed(1)}h`;
}

function getPresetRange(preset: Exclude<DatePreset, 'custom'>): { startDate: string; endDate: string } {
  const now = new Date();
  const today = formatIsoDate(now);
  const year = now.getFullYear();
  const month = now.getMonth();

  if (preset === 'today') {
    return { startDate: today, endDate: today };
  }
  if (preset === '7d') {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { startDate: formatIsoDate(start), endDate: today };
  }
  if (preset === 'this_month') {
    const start = new Date(year, month, 1);
    const end = new Date(year, month + 1, 0);
    return { startDate: formatIsoDate(start), endDate: formatIsoDate(end) };
  }
  if (preset === 'last_month') {
    const start = new Date(year, month - 1, 1);
    const end = new Date(year, month, 0);
    return { startDate: formatIsoDate(start), endDate: formatIsoDate(end) };
  }
  if (preset === 'last_2_months') {
    const start = new Date(year, month - 2, 1);
    const end = new Date(year, month, 0);
    return { startDate: formatIsoDate(start), endDate: formatIsoDate(end) };
  }
  return { startDate: '', endDate: '' };
}

export default function TimekeepingPage() {
  const user = useAuthStore((state) => state.user);
  const isReviewer = user?.role === 'manager' || user?.role === 'hr';
  const client = useQueryClient();

  const [preset, setPreset] = useState<DatePreset>(isReviewer ? 'last_month' : 'all');
  const initialRange = isReviewer ? getPresetRange('last_month') : { startDate: '', endDate: '' };
  const [startDate, setStartDate] = useState(initialRange.startDate);
  const [endDate, setEndDate] = useState(initialRange.endDate);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [searchText, setSearchText] = useState('');

  const applyPreset = (nextPreset: Exclude<DatePreset, 'custom'>) => {
    setPreset(nextPreset);
    const range = getPresetRange(nextPreset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const resetFilters = () => {
    setPreset('all');
    setStartDate('');
    setEndDate('');
    setStatusFilter('');
    setSearchText('');
  };

  const records = useQuery({
    queryKey: ['attendance', isReviewer ? 'team' : 'me', startDate, endDate, statusFilter],
    queryFn: async () => {
      const params: Record<string, string> = {};
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;
      if (statusFilter) params.status = statusFilter;
      return (await api.get<AttendanceRecord[]>(isReviewer ? '/attendance/team' : '/attendance/me', { params })).data;
    },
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

  const today = formatIsoDate(new Date());
  const todayRecord = records.data?.find(
    (record) => record.attendanceDate === today && (!record.employeeId || record.employeeId === user?.employeeId),
  );
  const canTrack = user?.role === 'employee';

  const filteredRecords = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return (records.data ?? []).filter((r) => {
      if (!q) return true;
      return (
        (r.employeeName ?? '').toLowerCase().includes(q)
        || (r.employeeId ?? '').toLowerCase().includes(q)
      );
    });
  }, [records.data, searchText]);

  const presentCount = filteredRecords.filter((r) => r.status === 'present').length;
  const lateCount = filteredRecords.filter((r) => r.status === 'late').length;

  const apiError = records.error as { response?: { status?: number; data?: { detail?: string } } } | null;
  const loadErrorMessage = apiError?.response?.status === 401
    ? 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để xem dữ liệu chấm công.'
    : apiError?.response?.status === 403
      ? 'Tài khoản hiện tại không có quyền xem bảng chấm công này.'
      : apiError?.response?.data?.detail ?? 'Không thể tải lịch sử chấm công. Hãy kiểm tra backend và thử tải lại.';
  const checkOutError = checkOut.error as { response?: { status?: number } } | null;

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to="/" className="text-sm text-indigo-700">← AI CompHub</Link>
          <h1 className="mt-3 text-2xl font-bold">Chấm công &amp; thời gian làm việc</h1>
          <p className="mt-1 text-sm text-slate-500">Theo dõi giờ vào, giờ ra, lọc theo khoảng ngày và trạng thái đi làm.</p>
        </div>
        <div className="flex items-center gap-3">
          <Link to="/leave" className="rounded-lg border px-3 py-2 text-sm font-semibold text-indigo-700">Nghỉ phép &amp; OT</Link>
          <span className="rounded-full bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-800">{user?.role}</span>
        </div>
      </header>

      {canTrack && (
        <section className="rounded-2xl border bg-white p-5">
          <p className="text-sm text-slate-600">Hôm nay · {new Date().toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button disabled={!!todayRecord || checkIn.isPending} onClick={() => checkIn.mutate()} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {todayRecord ? `Đã vào lúc ${dateTime(todayRecord.checkIn)}` : 'Chấm công vào'}
            </button>
            <button disabled={!todayRecord || !!todayRecord.checkOut || checkOut.isPending} onClick={() => checkOut.mutate()} className="rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50">
              {todayRecord?.checkOut ? `Đã ra lúc ${dateTime(todayRecord.checkOut)}` : 'Chấm công ra'}
            </button>
          </div>
          {checkIn.isError && !todayRecord && <p role="alert" className="mt-3 text-sm text-rose-700">Không thể ghi nhận giờ vào. Vui lòng tải lại và thử lại.</p>}
          {checkOut.isError && !todayRecord?.checkOut && (
            <p role="alert" className="mt-3 text-sm text-rose-700">
              {checkOutError?.response?.status === 404
                ? 'Backend đang chạy phiên bản cũ, chưa có API chấm công ra.'
                : checkOutError?.response?.status === 409
                  ? 'Không thể chấm công ra: có thể bạn chưa chấm công vào hoặc đã chấm công ra hôm nay.'
                  : 'Không thể ghi nhận giờ ra. Vui lòng kiểm tra kết nối backend và thử lại.'}
            </p>
          )}
          {checkIn.isError && todayRecord && <p role="status" className="mt-3 text-sm text-amber-700">Giờ vào đã được ghi nhận; tải lại để đồng bộ trạng thái.</p>}
        </section>
      )}

      {/* Filter Bar with Quick Date Presets + Custom Range + Status + Search */}
      <section className="space-y-4 rounded-2xl border bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Calendar size={16} className="text-indigo-600" />
            <span>Bộ lọc bảng chấm công</span>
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

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-xs font-medium text-slate-600">
            Từ ngày
            <input
              type="date"
              value={startDate}
              onChange={(e) => { setPreset('custom'); setStartDate(e.target.value); }}
              className="mt-1 w-full rounded-lg border px-3 py-2 text-sm text-slate-900"
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Đến ngày
            <input
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => { setPreset('custom'); setEndDate(e.target.value); }}
              className="mt-1 w-full rounded-lg border px-3 py-2 text-sm text-slate-900"
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Trạng thái
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">Tất cả trạng thái</option>
              <option value="present">Có mặt (đúng giờ)</option>
              <option value="late">Đi muộn</option>
            </select>
          </label>
          {isReviewer && (
            <label className="text-xs font-medium text-slate-600">
              Tìm nhân viên
              <div className="relative mt-1">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Tên hoặc Mã NV…"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  className="w-full rounded-lg border py-2 pl-8 pr-3 text-sm text-slate-900"
                />
              </div>
            </label>
          )}
          <div className="flex items-end">
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw size={14} /> Xóa bộ lọc
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 border-t pt-3 text-xs text-slate-600">
          <span>Hiển thị: <b className="text-slate-900">{filteredRecords.length}</b> lượt chấm công</span>
          <span>·</span>
          <span>Có mặt đúng giờ: <b className="text-emerald-700">{presentCount}</b></span>
          <span>·</span>
          <span>Đi muộn: <b className="text-amber-700">{lateCount}</b></span>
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
          <h2 className="font-semibold">{isReviewer ? 'Bảng chấm công nhân viên' : 'Lịch sử chấm công của tôi'}</h2>
          {(startDate || endDate) && (
            <span className="text-xs text-slate-500">
              Khoảng lọc: {startDate || '…'} → {endDate || '…'}
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                {isReviewer && <th className="p-4">Nhân viên</th>}
                <th className="p-4">Ngày</th>
                <th className="p-4">Giờ vào</th>
                <th className="p-4">Giờ ra</th>
                <th className="p-4">Tổng giờ</th>
                <th className="p-4">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredRecords.map((record) => (
                <tr key={record.id}>
                  {isReviewer && (
                    <td className="p-4">
                      <div className="font-medium">{record.employeeName}</div>
                      <small className="block text-slate-500">{record.employeeId}</small>
                    </td>
                  )}
                  <td className="p-4">{new Date(record.attendanceDate + 'T00:00:00+07:00').toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</td>
                  <td className="p-4">{dateTime(record.checkIn)}</td>
                  <td className="p-4">{dateTime(record.checkOut)}</td>
                  <td className="p-4 text-slate-600">{computeWorkedHours(record.checkIn, record.checkOut)}</td>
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
      </section>
    </main>
  );
}
