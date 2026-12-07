import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Pagination, usePagination } from '@/components/ui/Pagination';
import {
  createPayPeriod,
  exportPayroll,
  exportPayrollMLCsv,
  getPayPeriods,
  syncPayrollToML,
  updateDraftPaySlip,
} from '../api/exportPayroll';
import { PaySlipDetailModal } from '../components/PaySlipDetailModal';
import { PayrollSummaryCards } from '../components/PayrollSummaryCards';
import { PayrollStatusBadge } from '../components/PayrollStatusBadge';
import { useCalculateSalary } from '../hooks/useCalculateSalary';
import { payrollKeys, usePayrollData } from '../hooks/usePayrollData';
import { calculatePayrollTotals } from '../utils/payroll-calculator';
import type { IPaySlip } from '../types/payroll.types';
import { useAuthStore } from '@/store/useAuthStore';
import api from '@/lib/axios';

const money = (amount: number) => new Intl.NumberFormat('vi-VN').format(amount) + ' ₫';

export const PayrollListPage = () => {
  const [periodId, setPeriodId] = useState('');
  const [selectedSlip, setSelectedSlip] = useState<IPaySlip | null>(null);
  const [editingSlip, setEditingSlip] = useState<{ id: string; allowances: string; bonus: string; otherDeductions: string } | null>(null);
  const [showNewPeriod, setShowNewPeriod] = useState(false);
  const [newPeriod, setNewPeriod] = useState({ name: '', startDate: '', endDate: '' });
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const user = useAuthStore((state) => state.user);
  const isHr = user?.role === 'hr';
  const queryClient = useQueryClient();

  const periodsQuery = useQuery({ queryKey: ['payroll', 'periods'], queryFn: getPayPeriods });
  const { data: slips = [], isLoading, isError, error } = usePayrollData(periodId || undefined);
  const calculate = useCalculateSalary();

  const createPeriod = useMutation({
    mutationFn: createPayPeriod,
    onSuccess: async (created) => {
      setShowNewPeriod(false);
      setNewPeriod({ name: '', startDate: '', endDate: '' });
      setPeriodId(created.id);
      setErrorMessage('');
      setStatusMessage(`Đã tạo kỳ lương mới "${created.name}" (${created.id}). Bấm "Tính lương" để khởi tạo phiếu lương cho kỳ này.`);
      await queryClient.invalidateQueries({ queryKey: ['payroll', 'periods'] });
    },
    onError: (err) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setStatusMessage('');
      setErrorMessage(detail || 'Không thể tạo kỳ lương mới.');
    },
  });

  const approve = useMutation({
    mutationFn: async (id: string) => api.post(`/payroll/periods/${encodeURIComponent(id)}/approve`),
    onSuccess: async () => {
      setErrorMessage('');
      setStatusMessage('Đã phê duyệt và đóng băng lịch sử các phiếu lương trong kỳ.');
      await queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      await queryClient.invalidateQueries({ queryKey: ['payroll', 'periods'] });
    },
    onError: () => {
      setStatusMessage('');
      setErrorMessage('Không duyệt được kỳ lương. Hãy tải lại và kiểm tra trạng thái các phiếu.');
    },
  });

  const saveDraftSlip = useMutation({
    mutationFn: (draft: { id: string; allowances: number; bonus: number; otherDeductions: number }) =>
      updateDraftPaySlip(draft.id, { allowances: draft.allowances, bonus: draft.bonus, otherDeductions: draft.otherDeductions }),
    onSuccess: async () => {
      setEditingSlip(null);
      setErrorMessage('');
      setStatusMessage('Đã cập nhật khoản thưởng/phụ cấp và tự tính lại bảo hiểm & thuế TNCN.');
      await queryClient.invalidateQueries({ queryKey: payrollKeys.all });
    },
    onError: () => {
      setStatusMessage('');
      setErrorMessage('Không thể cập nhật phiếu lương nháp.');
    },
  });

  const syncToML = useMutation({
    mutationFn: (id: string) => syncPayrollToML(id, true),
    onSuccess: (res) => {
      setErrorMessage('');
      setStatusMessage(
        `${res.message} (Đã gửi ${res.rowsSubmitted} nhân viên, thêm mới ${res.rowsAdded} dòng vào Salary_Data.csv${res.retrainStarted ? ', đang train lại mô hình ở nền' : ''}).`,
      );
    },
    onError: (err) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setStatusMessage('');
      setErrorMessage(detail || 'Không thể đồng bộ dữ liệu sang ML Service.');
    },
  });

  const periods = useMemo(() => {
    const map = new Map<string, { name: string; status: string }>();
    for (const p of periodsQuery.data ?? []) {
      map.set(p.id, { name: p.name, status: p.status });
    }
    for (const slip of slips) {
      if (!map.has(slip.payPeriodId)) {
        map.set(slip.payPeriodId, { name: slip.payPeriodName ?? slip.payPeriodId, status: slip.status });
      }
    }
    return [...map.entries()];
  }, [periodsQuery.data, slips]);

  const selectedPeriodMeta = periodId ? periods.find(([id]) => id === periodId)?.[1] : undefined;
  const isPeriodApproved = selectedPeriodMeta?.status === 'approved' || (Boolean(periodId) && slips.length > 0 && slips.every((s) => s.status === 'approved'));
  const summary = useMemo(() => calculatePayrollTotals(slips), [slips]);
  const slipsPager = usePagination(slips, 10);

  useEffect(() => {
    slipsPager.resetPage();
  }, [periodId]);

  function handleCreatePeriod(e: FormEvent) {
    e.preventDefault();
    createPeriod.mutate(newPeriod);
  }

  return (
    <main className="mx-auto max-w-7xl space-y-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Quản lý bảng lương toàn công ty</h1>
          <p className="mt-1 text-sm text-slate-500">
            Tính lương theo ngày công, OT đã duyệt, BH bắt buộc 10,5% &amp; thuế TNCN lũy tiến 7 bậc; bảo toàn lịch sử nhân sự đã nghỉ và tái sử dụng Tổng thu nhập (Gross) cho `Salary_Data.csv`.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Kỳ lương" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" value={periodId} onChange={(event) => setPeriodId(event.target.value)}>
            <option value="">Tất cả kỳ lương</option>
            {periods.map(([id, info]) => (
              <option key={id} value={id}>{info.name} ({info.status === 'approved' ? 'Đã duyệt' : 'Nháp'})</option>
            ))}
          </select>
          {isHr && (
            <button type="button" onClick={() => setShowNewPeriod((v) => !v)} className="rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50">
              + Tạo kỳ lương
            </button>
          )}
          {isHr && (
            <button
              disabled={!periodId || isPeriodApproved || calculate.isPending}
              onClick={() => periodId && calculate.mutate({ payPeriodId: periodId })}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {calculate.isPending ? 'Đang tính…' : 'Tính lương'}
            </button>
          )}
          {isHr && periodId && slips.some((slip) => slip.status === 'draft') && (
            <button
              disabled={approve.isPending}
              onClick={() => {
                if (window.confirm('Duyệt và đóng băng lịch sử toàn bộ phiếu lương Nháp trong kỳ này?')) {
                  approve.mutate(periodId);
                }
              }}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {approve.isPending ? 'Đang duyệt…' : 'Duyệt kỳ lương'}
            </button>
          )}
          {isHr && (
            <button disabled={!periodId} onClick={() => periodId && exportPayroll(periodId)} className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold disabled:opacity-50">
              Xuất Excel
            </button>
          )}
          {isHr && (
            <button
              disabled={!periodId || slips.length === 0}
              onClick={() => periodId && exportPayrollMLCsv(periodId)}
              title="Xuất Tổng thu nhập (Gross quy đổi USD) + 19 đặc trưng nhân viên đúng chuẩn Salary_Data.csv"
              className="rounded-lg border border-violet-300 bg-violet-50 px-3.5 py-2 text-sm font-semibold text-violet-800 hover:bg-violet-100 disabled:opacity-50"
            >
              Xuất CSV cho ML
            </button>
          )}
          {isHr && (
            <button
              disabled={!periodId || !isPeriodApproved || syncToML.isPending}
              onClick={() => {
                if (periodId && window.confirm('Thêm Tổng thu nhập thực tế của kỳ lương đã duyệt vào Salary_Data.csv và chạy huấn luyện lại mô hình ML?')) {
                  syncToML.mutate(periodId);
                }
              }}
              title="Chỉ áp dụng cho kỳ lương đã duyệt để tránh nhiễu mô hình"
              className="rounded-lg bg-violet-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-50"
            >
              {syncToML.isPending ? 'Đang đồng bộ ML…' : 'Nạp Salary_Data & Train lại'}
            </button>
          )}
        </div>
      </header>

      {showNewPeriod && isHr && (
        <form onSubmit={handleCreatePeriod} className="grid gap-3 rounded-2xl border border-indigo-100 bg-white p-5 shadow-sm sm:grid-cols-4">
          <label className="text-xs font-medium text-slate-700">Tên kỳ lương
            <input required placeholder="VD: Tháng 12/2026" value={newPeriod.name} onChange={(e) => setNewPeriod({ ...newPeriod, name: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" />
          </label>
          <label className="text-xs font-medium text-slate-700">Ngày bắt đầu
            <input required type="date" value={newPeriod.startDate} onChange={(e) => setNewPeriod({ ...newPeriod, startDate: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" />
          </label>
          <label className="text-xs font-medium text-slate-700">Ngày kết thúc
            <input required type="date" value={newPeriod.endDate} onChange={(e) => setNewPeriod({ ...newPeriod, endDate: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" />
          </label>
          <div className="flex items-end gap-2">
            <button disabled={createPeriod.isPending} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {createPeriod.isPending ? 'Đang tạo…' : 'Lưu kỳ lương'}
            </button>
            <button type="button" onClick={() => setShowNewPeriod(false)} className="rounded-lg border px-3 py-2 text-sm text-slate-600">Hủy</button>
          </div>
        </form>
      )}

      {isLoading && <p role="status">Đang tải dữ liệu lương…</p>}
      {isError && <p role="alert" className="rounded-lg bg-rose-50 p-4 text-rose-700">Không thể tải dữ liệu lương: {(error as Error).message}</p>}
      {calculate.isError && <p role="alert" className="rounded-lg bg-rose-50 p-4 text-rose-700">Không thể tính lương. Kiểm tra kỳ lương chưa bị khóa.</p>}
      {calculate.isSuccess && <p role="status" className="rounded-lg bg-emerald-50 p-4 text-emerald-700">Đã tính lại bảng lương theo ngày công, OT, bảo hiểm 10,5% và thuế TNCN lũy tiến 7 bậc.</p>}
      {statusMessage && <p role="status" className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">{statusMessage}</p>}
      {errorMessage && <p role="alert" className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">{errorMessage}</p>}

      {isHr && (
        <p className="rounded-lg border border-indigo-100 bg-indigo-50 p-4 text-xs leading-5 text-indigo-950">
          <b>Công thức tính lương tự động:</b> Lương cơ bản theo ngày công thực tế (gồm cả nhân viên nghỉ giữa kỳ) + Phụ cấp phúc lợi + Thưởng + OT đã duyệt (150% ngày thường / 200% cuối tuần) − Bảo hiểm bắt buộc 10,5% (BHXH 8%, BHYT 1,5%, BHTN 1% theo trần) − Thuế TNCN lũy tiến 7 bậc (giảm trừ bản thân 11 triệu, NPT 4,4 triệu/người). Sau khi <b>Duyệt kỳ lương</b>, HR có thể nạp Tổng thu nhập (Gross) vào <code>Salary_Data.csv</code> để huấn luyện lại mô hình.
        </p>
      )}

      {!isLoading && !isError && (
        <>
          <PayrollSummaryCards summary={summary} />
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="p-4">Nhân viên</th>
                  <th className="p-4">Kỳ lương</th>
                  <th className="p-4">Công / OT</th>
                  <th className="p-4">Tổng thu nhập (Gross)</th>
                  <th className="p-4">BH 10,5%</th>
                  <th className="p-4">Thuế TNCN</th>
                  <th className="p-4">Thực nhận (Net)</th>
                  <th className="p-4">Trạng thái</th>
                  <th className="p-4">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {slipsPager.items.map((slip) => (
                  <tr key={slip.id}>
                    <td className="p-4">
                      <div className="flex items-center gap-2 font-medium">
                        <span>{slip.employeeName}</span>
                        {slip.employeeActive === false && (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">Đã nghỉ</span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">{slip.employeeId}{slip.department ? ` · ${slip.department}` : ''}</div>
                    </td>
                    <td className="p-4">{slip.payPeriodName ?? slip.payPeriodId}</td>
                    <td className="p-4 text-xs text-slate-600">
                      <div>{slip.actualWorkingDays ?? '—'}/{slip.standardWorkingDays ?? '—'} ngày</div>
                      <div>OT: {slip.overtimeHours ?? 0}h</div>
                    </td>
                    <td className="p-4 font-medium">{money(slip.grossSalary)}</td>
                    <td className="p-4 text-slate-600">{money(slip.insuranceDeduction)}</td>
                    <td className="p-4 text-slate-600">{money(slip.taxDeduction)}</td>
                    <td className="p-4 font-semibold text-indigo-700">{money(slip.netSalary)}</td>
                    <td className="p-4"><PayrollStatusBadge status={slip.status} /></td>
                    <td className="space-x-2 whitespace-nowrap p-4">
                      <button className="text-indigo-700 hover:underline" onClick={() => setSelectedSlip(slip)}>Chi tiết</button>
                      {isHr && slip.status === 'draft' && (
                        <button
                          className="text-amber-700 hover:underline"
                          onClick={() =>
                            setEditingSlip({
                              id: slip.id,
                              allowances: String(slip.allowances),
                              bonus: String(slip.bonus),
                              otherDeductions: String(slip.otherDeductions),
                            })
                          }
                        >
                          Sửa khoản
                        </button>
                      )}
                      <Link className="text-slate-600 hover:underline" to={`/payroll/${encodeURIComponent(slip.payPeriodId)}/detail`}>Kỳ</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            {!slips.length && <p className="p-6 text-center text-slate-500">Chưa có phiếu lương cho kỳ này. Hãy chọn kỳ lương và bấm "Tính lương".</p>}
            <Pagination
              currentPage={slipsPager.page}
              totalPages={slipsPager.totalPages}
              totalItems={slipsPager.totalItems}
              pageSize={slipsPager.pageSize}
              startItem={slipsPager.startItem}
              endItem={slipsPager.endItem}
              onPageChange={slipsPager.setPage}
              onPageSizeChange={slipsPager.setPageSize}
              itemLabel="phiếu lương"
            />
          </div>
        </>
      )}

      {editingSlip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setEditingSlip(null); }}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveDraftSlip.mutate({
                id: editingSlip.id,
                allowances: Math.max(0, Math.round(Number(editingSlip.allowances) || 0)),
                bonus: Math.max(0, Math.round(Number(editingSlip.bonus) || 0)),
                otherDeductions: Math.max(0, Math.round(Number(editingSlip.otherDeductions) || 0)),
              });
            }}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold">Chỉnh sửa khoản lương (Nháp)</h2>
            <label className="block text-sm">Phụ cấp (VNĐ)
              <input type="number" min={0} step={50000} value={editingSlip.allowances} onChange={(e) => setEditingSlip({ ...editingSlip, allowances: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" />
            </label>
            <label className="block text-sm">Thưởng (VNĐ)
              <input type="number" min={0} step={100000} value={editingSlip.bonus} onChange={(e) => setEditingSlip({ ...editingSlip, bonus: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" />
            </label>
            <label className="block text-sm">Khấu trừ khác (VNĐ)
              <input type="number" min={0} step={50000} value={editingSlip.otherDeductions} onChange={(e) => setEditingSlip({ ...editingSlip, otherDeductions: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingSlip(null)} className="rounded-lg border px-4 py-2 text-sm">Hủy</button>
              <button disabled={saveDraftSlip.isPending} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {saveDraftSlip.isPending ? 'Đang tính lại…' : 'Lưu & tính lại thuế'}
              </button>
            </div>
          </form>
        </div>
      )}

      <PaySlipDetailModal paySlip={selectedSlip} onClose={() => setSelectedSlip(null)} />
    </main>
  );
};
