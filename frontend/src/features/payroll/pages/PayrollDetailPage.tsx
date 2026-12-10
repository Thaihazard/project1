import { useParams } from 'react-router-dom';
import { Pagination, usePagination } from '@/components/ui/Pagination';
import { useTranslation } from '@/store/useLocaleStore';
import { usePayrollData } from '../hooks/usePayrollData';
import { calculatePayrollTotals } from '../utils/payroll-calculator';
import { PayrollSummaryCards } from '../components/PayrollSummaryCards';

export default function PayrollDetailPage() {
  const { periodId } = useParams<{ periodId: string }>();
  const { t } = useTranslation();
  const { data: slips = [], isLoading, isError } = usePayrollData(periodId);
  const pager = usePagination(slips, 10);

  if (isLoading) return <p className="surface-card p-6 text-sm text-olive-500">{t('common.loading')}</p>;
  if (isError) return <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">Unable to load pay period.</p>;

  return (
    <main className="mx-auto max-w-7xl space-y-6">
      <h1 className="text-2xl font-bold text-olive-950 dark:text-white">{t('payroll.detailTitle')} · {periodId}</h1>
      <PayrollSummaryCards summary={calculatePayrollTotals(slips)} />
      <div className="surface-card overflow-hidden">
        <h2 className="border-b border-olive-100 p-5 font-bold text-olive-950 dark:border-olive-700 dark:text-white">
          {t('pagination.payslips')} ({slips.length})
        </h2>
        <ul className="divide-y divide-olive-100 px-5 dark:divide-olive-800">
          {pager.items.map((slip) => (
            <li key={slip.id} className="flex justify-between py-3.5 text-sm">
              <span><b className="text-olive-950 dark:text-white">{slip.employeeName}</b> <small className="text-olive-400">· {slip.employeeId}</small></span>
              <strong className="tabular-nums text-olive-700 dark:text-olive-300">{new Intl.NumberFormat('vi-VN').format(slip.netSalary)} ₫</strong>
            </li>
          ))}
        </ul>
        <Pagination
          currentPage={pager.page}
          totalPages={pager.totalPages}
          totalItems={pager.totalItems}
          pageSize={pager.pageSize}
          startItem={pager.startItem}
          endItem={pager.endItem}
          onPageChange={pager.setPage}
          onPageSizeChange={pager.setPageSize}
          itemLabel={t('pagination.payslips')}
        />
      </div>
    </main>
  );
}
