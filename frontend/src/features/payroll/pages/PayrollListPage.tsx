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
import { useTranslation } from '@/store/useLocaleStore';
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
  const { t, locale } = useTranslation();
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
      setStatusMessage(
        locale === 'en'
          ? `Created pay period "${created.name}" (${created.id}). Click Calculate to generate draft slips.`
          : `Đã tạo kỳ lương mới "${created.name}" (${created.id}). Bấm "Tính lương" để khởi tạo phiếu lương cho kỳ này.`,
      );
      await queryClient.invalidateQueries({ queryKey: ['payroll', 'periods'] });
    },
    onError: (err) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setStatusMessage('');
      setErrorMessage(detail || 'Unable to create pay period.');
    },
  });

  const approve = useMutation({
    mutationFn: async (id: string) => api.post(`/payroll/periods/${encodeURIComponent(id)}/approve`),
    onSuccess: async () => {
      setErrorMessage('');
      setStatusMessage(locale === 'en' ? 'Pay period approved and historical snapshots locked.' : 'Đã phê duyệt và đóng băng lịch sử các phiếu lương trong kỳ.');
      await queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      await queryClient.invalidateQueries({ queryKey: ['payroll', 'periods'] });
    },
    onError: () => {
      setStatusMessage('');
      setErrorMessage('Unable to approve pay period.');
    },
  });

  const saveDraftSlip = useMutation({
    mutationFn: (draft: { id: string; allowances: number; bonus: number; otherDeductions: number }) =>
      updateDraftPaySlip(draft.id, { allowances: draft.allowances, bonus: draft.bonus, otherDeductions: draft.otherDeductions }),
    onSuccess: async () => {
      setEditingSlip(null);
      setErrorMessage('');
      setStatusMessage(locale === 'en' ? 'Draft payslip updated and taxes recalculated.' : 'Đã cập nhật khoản thưởng/phụ cấp và tự tính lại bảo hiểm & thuế TNCN.');
      await queryClient.invalidateQueries({ queryKey: payrollKeys.all });
    },
    onError: () => {
      setStatusMessage('');
      setErrorMessage('Unable to update draft payslip.');
    },
  });

  const syncToML = useMutation({
    mutationFn: (id: string) => syncPayrollToML(id, true),
    onSuccess: (res) => {
      setErrorMessage('');
      setStatusMessage(`${res.message} (${res.rowsSubmitted} submitted, ${res.rowsAdded} added to Salary_Data.csv).`);
    },
    onError: (err) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setStatusMessage('');
      setErrorMessage(detail || 'Unable to sync payroll data to ML Service.');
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
    <main className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-olive-950 dark:text-white">
            {isHr ? t('payroll.title') : t('payroll.teamTitle')}
          </h1>
          <p className="mt-1 text-xs leading-5 text-olive-500 dark:text-olive-400 sm:text-sm">
            {locale === 'en'
              ? 'Prorated attendance, approved OT, 10.5% statutory insurance, 7-bracket PIT, and Gross-to-ML Salary_Data sync.'
              : 'Tính lương theo ngày công, OT đã duyệt, BH bắt buộc 10,5% & thuế TNCN lũy tiến 7 bậc; bảo toàn lịch sử nhân sự đã nghỉ và tái sử dụng Gross cho Salary_Data.csv.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Pay period" className="rounded-xl border px-3 py-2 text-sm font-medium" value={periodId} onChange={(event) => setPeriodId(event.target.value)}>
            <option value="">{locale === 'en' ? 'All pay periods' : 'Tất cả kỳ lương'}</option>
            {periods.map(([id, info]) => (
              <option key={id} value={id}>{info.name} ({info.status === 'approved' ? t('status.approved') : t('status.draft')})</option>
            ))}
          </select>
          {isHr && (
            <button type="button" onClick={() => setShowNewPeriod((v) => !v)} className="btn-outline-olive">
              {locale === 'en' ? '+ New Period' : '+ Tạo kỳ lương'}
            </button>
          )}
          {isHr && (
            <button
              disabled={!periodId || isPeriodApproved || calculate.isPending}
              onClick={() => periodId && calculate.mutate({ payPeriodId: periodId })}
              className="btn-olive py-2"
            >
              {calculate.isPending ? '…' : (locale === 'en' ? 'Calculate' : 'Tính lương')}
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
              className="btn-olive-dark"
            >
              {approve.isPending ? '…' : (locale === 'en' ? 'Approve Period' : 'Duyệt kỳ lương')}
            </button>
          )}
          {isHr && (
            <button disabled={!periodId} onClick={() => periodId && exportPayroll(periodId)} className="btn-outline-olive">
              {locale === 'en' ? 'Export Excel' : 'Xuất Excel'}
            </button>
          )}
          {isHr && (
            <button disabled={!periodId || slips.length === 0} onClick={() => periodId && exportPayrollMLCsv(periodId)} className="btn-outline-olive">
              {locale === 'en' ? 'Export ML CSV' : 'Xuất CSV cho ML'}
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
              className="btn-olive-dark"
            >
              {syncToML.isPending ? '…' : (locale === 'en' ? 'Sync & Retrain ML' : 'Nạp Salary_Data & Train lại')}
            </button>
          )}
        </div>
      </header>

      {showNewPeriod && isHr && (
        <form onSubmit={handleCreatePeriod} className="surface-card grid gap-3 p-5 sm:grid-cols-4">
          <label className="text-xs font-semibold text-olive-600 dark:text-olive-300">{locale === 'en' ? 'Period name' : 'Tên kỳ lương'}
            <input required placeholder="VD: Tháng 12/2026" value={newPeriod.name} onChange={(e) => setNewPeriod({ ...newPeriod, name: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" />
          </label>
          <label className="text-xs font-semibold text-olive-600 dark:text-olive-300">{locale === 'en' ? 'Start date' : 'Ngày bắt đầu'}
            <input required type="date" value={newPeriod.startDate} onChange={(e) => setNewPeriod({ ...newPeriod, startDate: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" />
          </label>
          <label className="text-xs font-semibold text-olive-600 dark:text-olive-300">{locale === 'en' ? 'End date' : 'Ngày kết thúc'}
            <input required type="date" value={newPeriod.endDate} onChange={(e) => setNewPeriod({ ...newPeriod, endDate: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" />
          </label>
          <div className="flex items-end gap-2">
            <button disabled={createPeriod.isPending} className="btn-olive py-2">{createPeriod.isPending ? '…' : t('common.save')}</button>
            <button type="button" onClick={() => setShowNewPeriod(false)} className="btn-outline-olive py-2">{t('common.cancel')}</button>
          </div>
        </form>
      )}

      {isLoading && <p role="status" className="text-sm text-olive-500">{t('common.loading')}</p>}
      {isError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">{(error as Error).message}</p>}
      {calculate.isError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">Unable to calculate payroll.</p>}
      {calculate.isSuccess && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">{locale === 'en' ? 'Payroll recalculated.' : 'Đã tính lại bảng lương.'}</p>}
      {statusMessage && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">{statusMessage}</p>}
      {errorMessage && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">{errorMessage}</p>}

      {isHr && (
        <p className="rounded-2xl border border-olive-300/60 bg-olive-50 p-4 text-xs leading-5 text-olive-900 dark:border-olive-500/30 dark:bg-olive-500/10 dark:text-olive-200">
          <b>{locale === 'en' ? 'Formula:' : 'Công thức tính lương tự động:'}</b>{' '}
          {locale === 'en'
            ? 'Prorated Base + Allowances + Bonus + Approved OT (150%/200%) − 10.5% Statutory Insurance − 7-Bracket PIT.'
            : 'Lương cơ bản theo ngày công thực tế + Phụ cấp phúc lợi + Thưởng + OT đã duyệt (150% ngày thường / 200% cuối tuần) − Bảo hiểm bắt buộc 10,5% − Thuế TNCN lũy tiến 7 bậc.'}
        </p>
      )}

      {!isLoading && !isError && (
        <>
          <PayrollSummaryCards summary={summary} />
          <div className="surface-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-sm">
                <thead className="table-head-olive">
                  <tr>
                    <th className="p-4">{t('common.employee')}</th>
                    <th className="p-4">{locale === 'en' ? 'Period' : 'Kỳ lương'}</th>
                    <th className="p-4">{locale === 'en' ? 'Days / OT' : 'Công / OT'}</th>
                    <th className="p-4">Gross</th>
                    <th className="p-4">BH 10.5%</th>
                    <th className="p-4">PIT</th>
                    <th className="p-4">Net</th>
                    <th className="p-4">{t('common.status')}</th>
                    <th className="p-4">{t('common.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-olive-100 dark:divide-olive-800">
                  {slipsPager.items.map((slip) => (
                    <tr key={slip.id} className="transition-colors hover:bg-olive-50/70 dark:hover:bg-olive-800/40">
                      <td className="p-4">
                        <div className="flex items-center gap-2 font-semibold text-olive-950 dark:text-white">
                          <span>{slip.employeeName}</span>
                          {slip.employeeActive === false && (
                            <span className="rounded-full bg-olive-100 px-2 py-0.5 text-[11px] font-semibold text-olive-600 dark:bg-olive-800 dark:text-olive-300">{t('status.left')}</span>
                          )}
                        </div>
                        <div className="text-xs text-olive-400">{slip.employeeId}{slip.department ? ` · ${slip.department}` : ''}</div>
                      </td>
                      <td className="p-4">{slip.payPeriodName ?? slip.payPeriodId}</td>
                      <td className="p-4 text-xs text-olive-500 tabular-nums dark:text-olive-400">
                        <div>{slip.actualWorkingDays ?? '—'}/{slip.standardWorkingDays ?? '—'}</div>
                        <div>OT: {slip.overtimeHours ?? 0}h</div>
                      </td>
                      <td className="p-4 font-semibold tabular-nums">{money(slip.grossSalary)}</td>
                      <td className="p-4 text-olive-500 tabular-nums dark:text-olive-400">{money(slip.insuranceDeduction)}</td>
                      <td className="p-4 text-olive-500 tabular-nums dark:text-olive-400">{money(slip.taxDeduction)}</td>
                      <td className="p-4 font-bold tabular-nums text-olive-700 dark:text-olive-300">{money(slip.netSalary)}</td>
                      <td className="p-4"><PayrollStatusBadge status={slip.status} /></td>
                      <td className="space-x-2 whitespace-nowrap p-4">
                        <button className="rounded-lg border border-moss-600/30 bg-moss-50 px-2.5 py-1 text-xs font-semibold text-moss-800 transition hover:border-moss-600 hover:bg-moss-100 dark:border-moss-500/40 dark:bg-moss-950/60 dark:text-moss-200 dark:hover:bg-moss-900" onClick={() => setSelectedSlip(slip)}>{t('common.detail')}</button>
                        {isHr && slip.status === 'draft' && (
                          <button
                            className="rounded-lg border border-ochre-600/30 bg-ochre-50 px-2.5 py-1 text-xs font-semibold text-ochre-700 transition hover:border-ochre-600 hover:bg-ochre-100 dark:border-ochre-500/40 dark:bg-ochre-950/60 dark:text-ochre-300 dark:hover:bg-ochre-900"
                            onClick={() =>
                              setEditingSlip({
                                id: slip.id,
                                allowances: String(slip.allowances),
                                bonus: String(slip.bonus),
                                otherDeductions: String(slip.otherDeductions),
                              })
                            }
                          >
                            {t('common.edit')}
                          </button>
                        )}
                        <Link className="text-xs font-semibold text-olive-500 transition hover:text-moss-700 hover:underline dark:hover:text-moss-300" to={`/payroll/${encodeURIComponent(slip.payPeriodId)}/detail`}>Period</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!slips.length && <p className="p-6 text-center text-sm text-olive-400">{locale === 'en' ? 'No payslips found for this period.' : 'Chưa có phiếu lương cho kỳ này.'}</p>}
            <Pagination
              currentPage={slipsPager.page}
              totalPages={slipsPager.totalPages}
              totalItems={slipsPager.totalItems}
              pageSize={slipsPager.pageSize}
              startItem={slipsPager.startItem}
              endItem={slipsPager.endItem}
              onPageChange={slipsPager.setPage}
              onPageSizeChange={slipsPager.setPageSize}
              itemLabel={t('pagination.payslips')}
            />
          </div>
        </>
      )}

      {editingSlip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-olive-950/65 p-4 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) setEditingSlip(null); }}>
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
            className="surface-card w-full max-w-md space-y-4 p-6 shadow-2xl"
          >
            <h2 className="text-lg font-bold text-olive-950 dark:text-white">{locale === 'en' ? 'Edit Draft Payslip' : 'Chỉnh sửa khoản lương (Nháp)'}</h2>
            <label className="block text-sm font-medium">{locale === 'en' ? 'Allowances (VND)' : 'Phụ cấp (VNĐ)'}
              <input type="number" min={0} step={50000} value={editingSlip.allowances} onChange={(e) => setEditingSlip({ ...editingSlip, allowances: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2" />
            </label>
            <label className="block text-sm font-medium">{locale === 'en' ? 'Bonus (VND)' : 'Thưởng (VNĐ)'}
              <input type="number" min={0} step={100000} value={editingSlip.bonus} onChange={(e) => setEditingSlip({ ...editingSlip, bonus: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2" />
            </label>
            <label className="block text-sm font-medium">{locale === 'en' ? 'Other Deductions (VND)' : 'Khấu trừ khác (VNĐ)'}
              <input type="number" min={0} step={50000} value={editingSlip.otherDeductions} onChange={(e) => setEditingSlip({ ...editingSlip, otherDeductions: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingSlip(null)} className="btn-outline-olive">{t('common.cancel')}</button>
              <button disabled={saveDraftSlip.isPending} className="btn-olive">{saveDraftSlip.isPending ? t('common.saving') : t('common.save')}</button>
            </div>
          </form>
        </div>
      )}

      <PaySlipDetailModal paySlip={selectedSlip} onClose={() => setSelectedSlip(null)} />
    </main>
  );
};
