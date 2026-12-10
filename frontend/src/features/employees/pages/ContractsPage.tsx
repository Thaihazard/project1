import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Pagination, usePagination } from '@/components/ui/Pagination';
import api from '@/lib/axios';
import { useAuthStore } from '@/store/useAuthStore';
import { useTranslation } from '@/store/useLocaleStore';

interface Contract {
  id: string;
  employeeId: string;
  employeeName: string;
  contractType: string;
  startDate: string;
  endDate: string | null;
  baseSalary: number;
  status: string;
}

const money = (value: number) => new Intl.NumberFormat('vi-VN').format(value) + ' ₫';

export default function ContractsPage() {
  const user = useAuthStore((state) => state.user);
  const { t, locale } = useTranslation();
  const isHr = user?.role === 'hr';
  const client = useQueryClient();

  const [employeeId, setEmployeeId] = useState('');
  const [contractType, setContractType] = useState('Fixed-term');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [baseSalary, setBaseSalary] = useState('');

  const query = useQuery({
    queryKey: ['contracts', isHr || user?.role === 'manager' ? 'team' : 'me'],
    queryFn: async () => (await api.get<Contract[]>(isHr || user?.role === 'manager' ? '/contracts' : '/contracts/me')).data,
  });

  const create = useMutation({
    mutationFn: async () =>
      (
        await api.post('/contracts', {
          employeeId,
          contractType,
          startDate,
          endDate: endDate || null,
          baseSalary: Number(baseSalary),
        })
      ).data,
    onSuccess: () => {
      setEmployeeId('');
      setBaseSalary('');
      client.invalidateQueries({ queryKey: ['contracts'] });
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate();
  }

  const contractsPager = usePagination(query.data ?? [], 10);

  return (
    <main className="mx-auto max-w-6xl space-y-6">
      <header>
        <Link to="/" className="text-xs font-semibold text-olive-700 hover:underline dark:text-olive-300">{t('common.backHome')}</Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-olive-950 dark:text-white">{t('contracts.title')}</h1>
        <p className="mt-1 text-sm text-olive-500 dark:text-olive-400">
          {locale === 'en' ? 'Track contract types, effective terms, and contractual base salaries.' : 'Theo dõi loại hợp đồng, thời hạn và mức lương theo hợp đồng.'}
        </p>
      </header>

      {isHr && (
        <form onSubmit={submit} className="surface-card grid gap-3 p-5 md:grid-cols-3">
          <h2 className="font-bold text-olive-950 dark:text-white md:col-span-3">{locale === 'en' ? 'Create Employment Contract' : 'Tạo hồ sơ hợp đồng'}</h2>
          <label className="text-sm font-medium">{locale === 'en' ? 'Employee ID' : 'Mã nhân viên'}
            <input required value={employeeId} onChange={(event) => setEmployeeId(event.target.value)} placeholder="EMP-1001" className="mt-1 block w-full rounded-xl border p-2.5 text-sm" />
          </label>
          <label className="text-sm font-medium">{locale === 'en' ? 'Contract Type' : 'Loại hợp đồng'}
            <select value={contractType} onChange={(event) => setContractType(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm">
              <option>Fixed-term</option>
              <option>Indefinite</option>
              <option>Probation</option>
              <option>Seasonal</option>
            </select>
          </label>
          <label className="text-sm font-medium">{locale === 'en' ? 'Base Salary (VND)' : 'Lương theo hợp đồng'}
            <input required type="number" min="1" value={baseSalary} onChange={(event) => setBaseSalary(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm" />
          </label>
          <label className="text-sm font-medium">{locale === 'en' ? 'Start Date' : 'Ngày bắt đầu'}
            <input required type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm" />
          </label>
          <label className="text-sm font-medium">{locale === 'en' ? 'End Date (optional)' : 'Ngày kết thúc (nếu có)'}
            <input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm" />
          </label>
          <div className="flex items-end">
            <button disabled={create.isPending} className="btn-olive w-full">{locale === 'en' ? 'Save Contract' : 'Lưu hợp đồng'}</button>
          </div>
          {create.isError && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400 md:col-span-3">Unable to create contract.</p>}
        </form>
      )}

      <section className="surface-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="table-head-olive">
              <tr>
                <th className="p-4">{t('common.employee')}</th>
                <th className="p-4">{locale === 'en' ? 'Contract Type' : 'Loại hợp đồng'}</th>
                <th className="p-4">{locale === 'en' ? 'Term' : 'Thời hạn'}</th>
                <th className="p-4">{locale === 'en' ? 'Contract Salary' : 'Lương theo hợp đồng'}</th>
                <th className="p-4">{t('common.status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-olive-100 dark:divide-olive-800">
              {contractsPager.items.map((item) => (
                <tr key={item.id} className="transition-colors hover:bg-olive-50/70 dark:hover:bg-olive-800/40">
                  <td className="p-4">
                    <b className="text-olive-950 dark:text-white">{item.employeeName}</b>
                    <small className="block text-olive-400">{item.employeeId}</small>
                  </td>
                  <td className="p-4">{item.contractType}</td>
                  <td className="p-4 tabular-nums">{item.startDate} – {item.endDate ?? (locale === 'en' ? 'Indefinite' : 'Không thời hạn')}</td>
                  <td className="p-4 font-semibold tabular-nums text-olive-700 dark:text-olive-300">{money(item.baseSalary)}</td>
                  <td className="p-4">
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${item.status === 'active' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-olive-100 text-olive-600 dark:bg-olive-800 dark:text-olive-300'}`}>
                      {item.status === 'active' ? t('status.active') : item.status === 'terminated' ? t('status.terminated') : item.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!query.isLoading && !query.data?.length && <p className="p-8 text-center text-sm text-olive-400">{locale === 'en' ? 'No contracts found.' : 'Chưa có hợp đồng.'}</p>}
        <Pagination
          currentPage={contractsPager.page}
          totalPages={contractsPager.totalPages}
          totalItems={contractsPager.totalItems}
          pageSize={contractsPager.pageSize}
          startItem={contractsPager.startItem}
          endItem={contractsPager.endItem}
          onPageChange={contractsPager.setPage}
          onPageSizeChange={contractsPager.setPageSize}
          itemLabel={t('pagination.contracts')}
        />
      </section>
    </main>
  );
}
