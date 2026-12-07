import { X } from 'lucide-react';
import { useTranslation } from '@/store/useLocaleStore';
import type { IPaySlip } from '../types/payroll.types';
import { TaxBreakdownTable } from './TaxBreakdownTable';

const money = (amount: number) => new Intl.NumberFormat('vi-VN').format(amount) + ' ₫';

export function PaySlipDetailModal({ paySlip, onClose }: { paySlip: IPaySlip | null; onClose: () => void }) {
  const { t, locale } = useTranslation();
  if (!paySlip) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-olive-950/65 p-4 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section role="dialog" aria-modal="true" aria-labelledby="payslip-title" className="surface-card max-h-[90vh] w-full max-w-2xl overflow-y-auto p-6 shadow-2xl">
        <div className="flex items-start justify-between border-b border-olive-100 pb-4 dark:border-olive-700">
          <div>
            <h2 id="payslip-title" className="text-xl font-bold text-olive-950 dark:text-white">
              {locale === 'en' ? 'Payslip' : 'Phiếu lương'}: {paySlip.employeeName}
            </h2>
            <p className="mt-1 text-xs text-olive-500 dark:text-olive-400">
              {paySlip.payPeriodName ?? paySlip.payPeriodId}
              {paySlip.title ? ` · ${paySlip.title}` : ''}
              {paySlip.level ? ` (${paySlip.level})` : ''}
              {paySlip.employeeActive === false ? ` · ${t('status.left')}` : ''}
            </p>
          </div>
          <button className="rounded-lg p-1.5 text-olive-400 hover:bg-olive-100 dark:hover:bg-olive-800" onClick={onClose} aria-label={t('common.close')}>
            <X size={18} />
          </button>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
          {paySlip.standardWorkingDays != null && (
            <div><dt className="text-xs text-olive-400">{locale === 'en' ? 'Working days' : 'Ngày công'}</dt><dd className="mt-1 font-semibold tabular-nums">{paySlip.actualWorkingDays ?? 0} / {paySlip.standardWorkingDays}</dd></div>
          )}
          <div><dt className="text-xs text-olive-400">{locale === 'en' ? 'Unpaid leave' : 'Nghỉ không lương'}</dt><dd className="mt-1 font-semibold tabular-nums">{paySlip.unpaidLeaveDays ?? 0}</dd></div>
          <div><dt className="text-xs text-olive-400">OT</dt><dd className="mt-1 font-semibold tabular-nums">{paySlip.overtimeHours ?? 0}h</dd></div>
          <div><dt className="text-xs text-olive-400">{locale === 'en' ? 'Base (prorated)' : 'Lương cơ bản (theo công)'}</dt><dd className="mt-1 font-semibold tabular-nums">{money(paySlip.baseSalary)}</dd></div>
          <div><dt className="text-xs text-olive-400">{locale === 'en' ? 'Allowances' : 'Phụ cấp'}</dt><dd className="mt-1 font-semibold tabular-nums">{money(paySlip.allowances)}</dd></div>
          <div><dt className="text-xs text-olive-400">{locale === 'en' ? 'Bonus' : 'Thưởng'}</dt><dd className="mt-1 font-semibold tabular-nums">{money(paySlip.bonus)}</dd></div>
          <div><dt className="text-xs text-olive-400">{locale === 'en' ? 'OT Pay' : 'Lương OT'}</dt><dd className="mt-1 font-semibold tabular-nums">{money(paySlip.overtimePay)}</dd></div>
          <div><dt className="text-xs text-olive-400">Gross</dt><dd className="mt-1 font-bold tabular-nums text-olive-950 dark:text-white">{money(paySlip.grossSalary)}</dd></div>
          <div><dt className="text-xs text-olive-400">BH 10.5%</dt><dd className="mt-1 font-semibold tabular-nums text-olive-700 dark:text-olive-300">−{money(paySlip.insuranceDeduction)}</dd></div>
          <div><dt className="text-xs text-olive-400">{locale === 'en' ? 'Taxable income' : 'Thu nhập tính thuế'}</dt><dd className="mt-1 font-semibold tabular-nums">{money(paySlip.taxableIncome ?? 0)}</dd></div>
          <div><dt className="text-xs text-olive-400">{locale === 'en' ? 'Income Tax' : 'Thuế TNCN'}</dt><dd className="mt-1 font-semibold tabular-nums text-rose-600 dark:text-rose-400">−{money(paySlip.taxDeduction)}</dd></div>
          <div><dt className="text-xs text-olive-400">{locale === 'en' ? 'Other deductions' : 'Khấu trừ khác'}</dt><dd className="mt-1 font-semibold tabular-nums">−{money(paySlip.otherDeductions)}</dd></div>
          <div className="olive-spotlight col-span-2 p-4 sm:col-span-3">
            <dt className="text-xs font-semibold uppercase tracking-wider text-olive-300">{locale === 'en' ? 'Net Pay' : 'Thực nhận (Net)'}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-white">{money(paySlip.netSalary)}</dd>
          </div>
        </dl>

        {(paySlip.insuranceBreakdown?.length ?? 0) > 0 && (
          <div className="mt-5">
            <h3 className="mb-2 text-sm font-bold text-olive-950 dark:text-white">{locale === 'en' ? 'Statutory Insurance Breakdown' : 'Chi tiết bảo hiểm bắt buộc'}</h3>
            <TaxBreakdownTable deductions={paySlip.insuranceBreakdown ?? []} />
          </div>
        )}

        <div className="mt-5">
          <h3 className="mb-2 text-sm font-bold text-olive-950 dark:text-white">{locale === 'en' ? '7-Bracket PIT Breakdown' : 'Chi tiết thuế TNCN (biểu lũy tiến 7 bậc)'}</h3>
          <TaxBreakdownTable deductions={paySlip.taxBreakdown ?? []} />
        </div>
      </section>
    </div>
  );
}
