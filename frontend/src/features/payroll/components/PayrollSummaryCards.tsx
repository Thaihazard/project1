import { useTranslation } from '@/store/useLocaleStore';
import type { IPayrollSummary } from '../types/payroll.types';

const money = (amount: number) => new Intl.NumberFormat('vi-VN').format(amount) + ' ₫';

export function PayrollSummaryCards({ summary }: { summary: IPayrollSummary }) {
  const { locale } = useTranslation();
  const cards: Array<[string, string, boolean]> = [
    [locale === 'en' ? 'Employees' : 'Nhân viên', summary.employeeCount.toLocaleString('vi-VN'), true],
    [locale === 'en' ? 'Total Gross' : 'Tổng quỹ lương', money(summary.totalGross), false],
    [locale === 'en' ? 'Total Net' : 'Thực nhận', money(summary.totalNet), false],
    [locale === 'en' ? 'Income Tax (PIT)' : 'Thuế TNCN', money(summary.totalTax), false],
  ];
  return (
    <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Payroll summary">
      {cards.map(([label, value, spotlight]) => (
        <article
          key={label}
          className={spotlight ? 'olive-spotlight p-5' : 'surface-card p-5'}
        >
          <p className={`text-xs font-semibold uppercase tracking-wider ${spotlight ? 'text-olive-300' : 'text-olive-400'}`}>
            {label}
          </p>
          <p className={`mt-2.5 text-xl font-bold tabular-nums ${spotlight ? 'text-white' : 'text-olive-950 dark:text-white'}`}>
            {value}
          </p>
        </article>
      ))}
    </section>
  );
}
