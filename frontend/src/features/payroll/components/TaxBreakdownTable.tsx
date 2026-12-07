import { useTranslation } from '@/store/useLocaleStore';
import type { ITaxDeduction } from '../types/payroll.types';

const money = (amount: number) => new Intl.NumberFormat('vi-VN').format(amount) + ' ₫';

export function TaxBreakdownTable({ deductions }: { deductions: ITaxDeduction[] }) {
  const { locale } = useTranslation();
  if (!deductions.length) {
    return (
      <p className="text-sm text-olive-400">
        {locale === 'en' ? 'No detailed deduction breakdown available.' : 'Chưa có dữ liệu chi tiết khấu trừ.'}
      </p>
    );
  }
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-olive-200 text-xs uppercase tracking-wider text-olive-400 dark:border-olive-700">
          <th className="py-2">{locale === 'en' ? 'Deduction item' : 'Khoản khấu trừ'}</th>
          <th className="py-2 text-right">{locale === 'en' ? 'Amount' : 'Số tiền'}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-olive-100 dark:divide-olive-800">
        {deductions.map((item, index) => (
          <tr key={`${item.name}-${index}`}>
            <td className="py-2 text-olive-700 dark:text-olive-200">{item.name}</td>
            <td className="py-2 text-right font-medium tabular-nums text-olive-950 dark:text-white">{money(item.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
