import type { TranslationKey } from '@/i18n/vi';
import { useTranslation } from '@/store/useLocaleStore';
import type { PayrollStatus } from '../types/payroll.types';

const statusKeys: Record<PayrollStatus, TranslationKey> = {
  draft: 'status.draft',
  processing: 'status.processing',
  approved: 'status.approved',
  paid: 'status.paid',
};

const statusStyles: Record<PayrollStatus, string> = {
  draft: 'bg-olive-100 text-olive-800 dark:bg-olive-500/15 dark:text-olive-300',
  processing: 'bg-olive-100 text-olive-800 dark:bg-olive-800 dark:text-olive-200',
  approved: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  paid: 'bg-olive-900 text-olive-300 dark:bg-olive-500 dark:text-olive-950',
};

export function PayrollStatusBadge({ status }: { status: PayrollStatus }) {
  const { t } = useTranslation();
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyles[status]}`}>
      {t(statusKeys[status])}
    </span>
  );
}
