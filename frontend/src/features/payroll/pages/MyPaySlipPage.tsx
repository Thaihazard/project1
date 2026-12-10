import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from '@/store/useLocaleStore';
import { PaySlipDetailModal } from '../components/PaySlipDetailModal';
import { PayrollStatusBadge } from '../components/PayrollStatusBadge';
import { useMyCompensation, useMyPaySlip } from '../hooks/usePayrollData';

const money = (amount: number) => new Intl.NumberFormat('vi-VN').format(amount) + ' ₫';

export default function MyPaySlipPage() {
  const { paySlipId } = useParams<{ paySlipId: string }>();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const { t, locale } = useTranslation();
  const compensation = useMyCompensation();
  const selectedSlip = useMyPaySlip(paySlipId);
  const slip = paySlipId ? selectedSlip.data : compensation.data?.latestPayslip ?? undefined;

  if (paySlipId ? selectedSlip.isLoading : compensation.isLoading) return <p className="surface-card p-6 text-sm text-olive-500">{t('common.loading')}</p>;
  if (paySlipId ? selectedSlip.isError : compensation.isError) return <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">{locale === 'en' ? 'Unable to load payslip.' : 'Không thể tải thông tin lương.'}</p>;

  if (!paySlipId && compensation.data && !slip) {
    return (
      <main className="mx-auto max-w-3xl space-y-5">
        <section className="olive-spotlight p-6">
          <h1 className="text-2xl font-bold text-white">{t('payroll.mySlipTitle')}</h1>
          <p className="mt-1.5 text-sm text-olive-300">{compensation.data.employeeName} · {compensation.data.employeeId}</p>
          <p className="mt-6 text-xs font-semibold uppercase tracking-wider text-olive-300">{t('dash.empBaseSalary')}</p>
          <p className="mt-1 text-3xl font-bold tabular-nums text-white">
            {money(compensation.data.baseSalary)} <span className="text-sm font-normal text-olive-300">{t('common.monthSuffix')}</span>
          </p>
        </section>
        <section className="rounded-2xl border border-olive-300/60 bg-olive-50 p-5 text-sm leading-6 text-olive-900 dark:border-olive-500/30 dark:bg-olive-500/10 dark:text-olive-200">
          {locale === 'en'
            ? 'No payslip has been generated for you yet. The base salary above reflects your HR profile.'
            : 'Chưa có phiếu lương cho bạn. HR cần chọn kỳ lương và bấm Tính lương để tạo phiếu nháp.'}
        </section>
      </main>
    );
  }

  if (!slip) return <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">Payslip not found.</p>;

  return (
    <main className="mx-auto max-w-3xl space-y-5">
      <div className="olive-spotlight p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-white">{t('payroll.mySlipTitle')}</h1>
            <p className="mt-1 text-sm text-olive-300">{slip.payPeriodName ?? slip.payPeriodId}</p>
          </div>
          <PayrollStatusBadge status={slip.status} />
        </div>
        <p className="mt-6 text-xs font-semibold uppercase tracking-wider text-olive-300">{locale === 'en' ? 'Net Salary' : 'Thực nhận (Net)'}</p>
        <p className="mt-1 text-3xl font-bold tabular-nums text-white">{money(slip.netSalary)}</p>
      </div>

      <section aria-label="Summary" className="surface-card p-6">
        <h2 className="mb-4 text-sm font-bold uppercase tracking-wider text-olive-500 dark:text-olive-300">
          {locale === 'en' ? 'Income & Deductions Summary' : 'Tóm tắt thu nhập & khấu trừ'}
        </h2>
        <dl className="space-y-2.5 text-sm">
          <div className="flex justify-between gap-4"><dt className="text-olive-500 dark:text-olive-400">{locale === 'en' ? 'Base Salary' : 'Lương cơ bản'}</dt><dd className="font-semibold tabular-nums">{money(slip.baseSalary)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-olive-500 dark:text-olive-400">{locale === 'en' ? 'Allowances' : 'Phụ cấp'}</dt><dd className="font-semibold tabular-nums">{money(slip.allowances)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-olive-500 dark:text-olive-400">{locale === 'en' ? 'Bonus' : 'Thưởng'}</dt><dd className="font-semibold tabular-nums">{money(slip.bonus)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-olive-500 dark:text-olive-400">{locale === 'en' ? 'Overtime Pay' : 'Tiền làm thêm (OT)'}</dt><dd className="font-semibold tabular-nums">{money(slip.overtimePay)}</dd></div>
          <div className="flex justify-between gap-4 border-t border-olive-200 pt-2.5 font-bold dark:border-olive-700"><dt>Gross</dt><dd className="tabular-nums">{money(slip.grossSalary)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-olive-500 dark:text-olive-400">{locale === 'en' ? 'Income Tax (PIT)' : 'Khấu trừ thuế TNCN'}</dt><dd className="font-semibold tabular-nums text-rose-600 dark:text-rose-400">−{money(slip.taxDeduction)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-olive-500 dark:text-olive-400">{locale === 'en' ? 'Statutory Insurance' : 'Khấu trừ bảo hiểm'}</dt><dd className="font-semibold tabular-nums text-olive-700 dark:text-olive-300">−{money(slip.insuranceDeduction)}</dd></div>
          {slip.otherDeductions > 0 && (
            <div className="flex justify-between gap-4"><dt className="text-olive-500 dark:text-olive-400">{locale === 'en' ? 'Other Deductions' : 'Khoản khấu trừ khác'}</dt><dd className="font-semibold tabular-nums text-rose-600 dark:text-rose-400">−{money(slip.otherDeductions)}</dd></div>
          )}
        </dl>
        <button className="btn-olive mt-6" onClick={() => setDetailsOpen(true)}>
          {t('common.detail')}
        </button>
      </section>

      <PaySlipDetailModal paySlip={detailsOpen ? slip : null} onClose={() => setDetailsOpen(false)} />
    </main>
  );
}
