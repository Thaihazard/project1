import { useTranslation } from '@/store/useLocaleStore';
import type { IPayrollSummary } from '../types/payroll.types';

const money = (amount: number) => new Intl.NumberFormat('vi-VN').format(amount) + ' ₫';

export function PayrollSummaryCards({ summary }: { summary: IPayrollSummary }) {
  const { locale } = useTranslation();
  const cards: Array<[string, string]> = [
    [locale === 'en' ? 'Employees' : 'Phiếu Lương', summary.employeeCount.toLocaleString('vi-VN')],
    [locale === 'en' ? 'Total Gross' : 'Tổng quỹ lương', money(summary.totalGross)],
    [locale === 'en' ? 'Total Net' : 'Thực nhận', money(summary.totalNet)],
    [locale === 'en' ? 'Income Tax (PIT)' : 'Thuế TNCN', money(summary.totalTax)],
  ];
  return (
    <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Payroll summary">
      {cards.map(([label, value]) => (
        <article key={label} className="surface-card p-5 transition hover:border-olive-400 dark:hover:border-olive-600">
          <p className="text-xs font-semibold uppercase tracking-wider text-olive-500 dark:text-olive-400">{label}</p>
          <p className="mt-2.5 text-xl font-bold tabular-nums text-olive-950 dark:text-olive-50">{value}</p>
        </article>
      ))}
    </section>
  );
}
