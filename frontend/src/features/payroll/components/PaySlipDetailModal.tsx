import type { IPaySlip } from '../types/payroll.types';
import { TaxBreakdownTable } from './TaxBreakdownTable';

const money = (amount: number) => new Intl.NumberFormat('vi-VN').format(amount) + ' ₫';

export function PaySlipDetailModal({ paySlip, onClose }: { paySlip: IPaySlip | null; onClose: () => void }) {
  if (!paySlip) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section role="dialog" aria-modal="true" aria-labelledby="payslip-title" className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between border-b pb-4">
          <div>
            <h2 id="payslip-title" className="text-xl font-bold">Phiếu lương: {paySlip.employeeName}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {paySlip.payPeriodName ?? paySlip.payPeriodId}
              {paySlip.title ? ` · ${paySlip.title}` : ''}
              {paySlip.level ? ` (${paySlip.level})` : ''}
              {paySlip.employeeActive === false ? ' · Đã nghỉ việc' : ''}
            </p>
          </div>
          <button className="rounded-lg px-3 py-1 text-slate-500 hover:bg-slate-100" onClick={onClose} aria-label="Đóng">✕</button>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
          {paySlip.standardWorkingDays != null && (
            <div><dt className="text-slate-500">Ngày công</dt><dd className="mt-1 font-medium">{paySlip.actualWorkingDays ?? 0} / {paySlip.standardWorkingDays} ngày</dd></div>
          )}
          <div><dt className="text-slate-500">Nghỉ không lương</dt><dd className="mt-1 font-medium">{paySlip.unpaidLeaveDays ?? 0} ngày</dd></div>
          <div><dt className="text-slate-500">Làm thêm giờ (OT)</dt><dd className="mt-1 font-medium">{paySlip.overtimeHours ?? 0} giờ</dd></div>
          <div><dt className="text-slate-500">Lương cơ bản (theo công)</dt><dd className="mt-1 font-medium">{money(paySlip.baseSalary)}</dd></div>
          <div><dt className="text-slate-500">Phụ cấp</dt><dd className="mt-1 font-medium">{money(paySlip.allowances)}</dd></div>
          <div><dt className="text-slate-500">Thưởng</dt><dd className="mt-1 font-medium">{money(paySlip.bonus)}</dd></div>
          <div><dt className="text-slate-500">Lương OT</dt><dd className="mt-1 font-medium">{money(paySlip.overtimePay)}</dd></div>
          <div><dt className="text-slate-500">Tổng thu nhập (Gross)</dt><dd className="mt-1 font-semibold text-slate-900">{money(paySlip.grossSalary)}</dd></div>
          <div><dt className="text-slate-500">Bảo hiểm bắt buộc (10,5%)</dt><dd className="mt-1 font-medium text-amber-800">-{money(paySlip.insuranceDeduction)}</dd></div>
          <div><dt className="text-slate-500">Thu nhập tính thuế</dt><dd className="mt-1 font-medium">{money(paySlip.taxableIncome ?? 0)}</dd></div>
          <div><dt className="text-slate-500">Thuế TNCN (lũy tiến)</dt><dd className="mt-1 font-medium text-rose-700">-{money(paySlip.taxDeduction)}</dd></div>
          <div><dt className="text-slate-500">Khấu trừ khác</dt><dd className="mt-1 font-medium">-{money(paySlip.otherDeductions)}</dd></div>
          <div className="sm:col-span-3 rounded-xl bg-indigo-50 p-3">
            <dt className="text-xs text-indigo-700">Thực nhận (Net)</dt>
            <dd className="mt-1 text-xl font-bold text-indigo-900">{money(paySlip.netSalary)}</dd>
          </div>
        </dl>

        {(paySlip.insuranceBreakdown?.length ?? 0) > 0 && (
          <div className="mt-5">
            <h3 className="mb-2 text-sm font-semibold">Chi tiết bảo hiểm bắt buộc</h3>
            <TaxBreakdownTable deductions={paySlip.insuranceBreakdown ?? []} />
          </div>
        )}

        <div className="mt-5">
          <h3 className="mb-2 text-sm font-semibold">Chi tiết thuế TNCN (biểu lũy tiến 7 bậc)</h3>
          <TaxBreakdownTable deductions={paySlip.taxBreakdown ?? []} />
        </div>
      </section>
    </div>
  );
}
