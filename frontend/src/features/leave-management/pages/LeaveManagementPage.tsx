import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Pagination, usePagination } from '@/components/ui/Pagination';
import api from '@/lib/axios';
import { useAuthStore } from '@/store/useAuthStore';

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

const statusLabel: Record<string, string> = { pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Từ chối' };
const leaveTypeLabel: Record<string, string> = {
  annual: 'Nghỉ phép năm',
  sick: 'Nghỉ ốm',
  personal: 'Việc riêng',
  unpaid: 'Nghỉ không lương',
};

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
  const client = useQueryClient();
  const isManager = user?.role === 'manager';
  const isHr = user?.role === 'hr';
  const isReviewer = isManager || isHr;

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
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <header>
        <Link to="/" className="text-sm text-indigo-700">← AI CompHub</Link>
        <h1 className="mt-3 text-2xl font-bold">{isManager ? 'Duyệt nghỉ phép & làm thêm giờ (OT)' : 'Nghỉ phép & làm thêm giờ'}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {isManager
            ? 'Phê duyệt hoặc từ chối đơn nghỉ phép và đăng ký OT của nhân viên thuộc phòng ban bạn quản lý.'
            : isHr
              ? 'Chế độ chỉ xem. Quyền duyệt đơn nghỉ phép và OT thuộc về Quản lý phòng ban.'
              : 'Gửi yêu cầu nghỉ phép, nghỉ ốm, việc riêng và đăng ký làm thêm giờ.'}
        </p>
      </header>

      {isReviewer && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-white p-4 shadow-sm">
          <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
            {(
              [
                ['pending', `Chờ duyệt (${allLeaves.filter((i) => i.status === 'pending').length + allOvertime.filter((i) => i.status === 'pending').length})`],
                ['approved', 'Đã duyệt'],
                ['rejected', 'Từ chối'],
                ['all', 'Tất cả'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`rounded-lg px-3 py-1.5 transition-colors ${
                  statusFilter === key ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {isHr && (
            <Link to="/timekeeping" className="text-xs font-semibold text-indigo-700 hover:underline">
              Mở Báo cáo công tổng hợp →
            </Link>
          )}
        </div>
      )}

      {!isReviewer && (
        <div className="grid gap-5 lg:grid-cols-2">
          <form onSubmit={submitLeave} className="space-y-4 rounded-2xl border bg-white p-5">
            <h2 className="font-semibold">Tạo đơn nghỉ</h2>
            <label className="block text-sm">Loại nghỉ
              <select value={leaveType} onChange={(event) => setLeaveType(event.target.value)} className="mt-1 block w-full rounded-lg border p-2">
                <option value="annual">Nghỉ phép năm</option>
                <option value="sick">Nghỉ ốm</option>
                <option value="personal">Nghỉ việc riêng</option>
                <option value="unpaid">Nghỉ không lương</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm">Từ ngày<input required type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="mt-1 block w-full rounded-lg border p-2" /></label>
              <label className="text-sm">Đến ngày<input required type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="mt-1 block w-full rounded-lg border p-2" /></label>
            </div>
            <label className="block text-sm">Lý do<textarea required minLength={4} value={reason} onChange={(event) => setReason(event.target.value)} className="mt-1 block w-full rounded-lg border p-2" /></label>
            <button disabled={leaveMutation.isPending} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Gửi đơn nghỉ</button>
            {leaveMutation.isError && <p role="alert" className="text-sm text-rose-700">Không gửi được đơn nghỉ.</p>}
          </form>

          <form onSubmit={submitOvertime} className="space-y-4 rounded-2xl border bg-white p-5">
            <h2 className="font-semibold">Đăng ký làm thêm giờ</h2>
            <label className="block text-sm">Ngày làm thêm<input required type="date" value={workDate} onChange={(event) => setWorkDate(event.target.value)} className="mt-1 block w-full rounded-lg border p-2" /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm">Từ giờ<input required type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} className="mt-1 block w-full rounded-lg border p-2" /></label>
              <label className="text-sm">Đến giờ<input required type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} className="mt-1 block w-full rounded-lg border p-2" /></label>
            </div>
            <label className="block text-sm">Công việc / lý do<textarea required minLength={4} value={overtimeReason} onChange={(event) => setOvertimeReason(event.target.value)} className="mt-1 block w-full rounded-lg border p-2" /></label>
            <button disabled={overtimeMutation.isPending} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Gửi đăng ký OT</button>
            {overtimeMutation.isError && <p role="alert" className="text-sm text-rose-700">Không gửi được đăng ký OT.</p>}
            <p className="text-xs text-slate-500">Đơn OT sau khi được Quản lý phê duyệt sẽ tự động tính vào Bảng lương kỳ tương ứng.</p>
          </form>
        </div>
      )}

      {leaveQuery.isError && <p role="alert" className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">Không tải được danh sách đơn. Hãy kiểm tra đăng nhập và quyền Quản lý.</p>}
      {decisionMutation.isError && <p role="alert" className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">Không cập nhật được quyết định. Chỉ Quản lý phụ trách phòng ban mới được duyệt đơn đang chờ.</p>}

      <section className="overflow-hidden rounded-2xl border bg-white shadow-sm">
        <h2 className="border-b p-5 font-semibold">{isReviewer ? `Đơn nghỉ phép (${visibleLeaves.length})` : 'Đơn nghỉ của tôi'}</h2>
        {leavePager.items.map((item) => (
          <article key={item.id} className="flex flex-wrap items-center justify-between gap-4 border-b p-5 last:border-0">
            <div>
              <b>
                {isReviewer ? `${item.employeeName || item.employeeId} (${item.employeeId}) · ` : ''}
                {leaveTypeLabel[item.leaveType] ?? item.leaveType}
              </b>
              <p className="mt-1 text-sm text-slate-500">{item.startDate} – {item.endDate} · {item.leaveDays} ngày{item.department ? ` · ${item.department}` : ''}</p>
              <p className="mt-1 text-sm">{item.reason}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                item.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : item.status === 'rejected' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-800'
              }`}>
                {statusLabel[item.status] ?? item.status}
              </span>
              {isManager && item.status === 'pending' && (
                <>
                  <button disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate({ kind: 'leave', id: item.id, decision: 'rejected' })} className="rounded-lg border px-3 py-2 text-xs disabled:opacity-50">Từ chối</button>
                  <button disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate({ kind: 'leave', id: item.id, decision: 'approved' })} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs text-white disabled:opacity-50">Duyệt</button>
                </>
              )}
            </div>
          </article>
        ))}
        {!leaveQuery.isLoading && !visibleLeaves.length && <p className="p-6 text-sm text-slate-500">Không có đơn nghỉ phù hợp bộ lọc.</p>}
        <Pagination
          currentPage={leavePager.page}
          totalPages={leavePager.totalPages}
          totalItems={leavePager.totalItems}
          pageSize={leavePager.pageSize}
          startItem={leavePager.startItem}
          endItem={leavePager.endItem}
          onPageChange={leavePager.setPage}
          onPageSizeChange={leavePager.setPageSize}
          itemLabel="đơn nghỉ phép"
        />
      </section>

      <section className="overflow-hidden rounded-2xl border bg-white shadow-sm">
        <h2 className="border-b p-5 font-semibold">{isReviewer ? `Đăng ký làm thêm giờ (${visibleOvertime.length})` : 'Đăng ký làm thêm của tôi'}</h2>
        {overtimePager.items.map((item) => (
          <article key={item.id} className="flex flex-wrap items-center justify-between gap-4 border-b p-5 last:border-0">
            <div>
              <b>{isReviewer ? `${item.employeeName} (${item.employeeId}) · ` : ''}{item.workDate}</b>
              <p className="mt-1 text-sm text-slate-500">{item.startTime.slice(0, 5)} – {item.endTime.slice(0, 5)} · {item.hours} giờ{item.department ? ` · ${item.department}` : ''}</p>
              <p className="mt-1 text-sm">{item.reason}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                item.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : item.status === 'rejected' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-800'
              }`}>
                {statusLabel[item.status] ?? item.status}
              </span>
              {isManager && item.status === 'pending' && (
                <>
                  <button disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate({ kind: 'overtime', id: item.id, decision: 'rejected' })} className="rounded-lg border px-3 py-2 text-xs disabled:opacity-50">Từ chối</button>
                  <button disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate({ kind: 'overtime', id: item.id, decision: 'approved' })} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs text-white disabled:opacity-50">Duyệt OT</button>
                </>
              )}
            </div>
          </article>
        ))}
        {!overtimeQuery.isLoading && !visibleOvertime.length && <p className="p-6 text-sm text-slate-500">Không có đăng ký OT phù hợp bộ lọc.</p>}
        <Pagination
          currentPage={overtimePager.page}
          totalPages={overtimePager.totalPages}
          totalItems={overtimePager.totalItems}
          pageSize={overtimePager.pageSize}
          startItem={overtimePager.startItem}
          endItem={overtimePager.endItem}
          onPageChange={overtimePager.setPage}
          onPageSizeChange={overtimePager.setPageSize}
          itemLabel="đăng ký OT"
        />
      </section>
    </main>
  );
}
