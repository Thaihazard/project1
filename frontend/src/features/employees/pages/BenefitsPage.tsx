import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Pagination, usePagination } from '@/components/ui/Pagination';
import api from '@/lib/axios';
import { useAuthStore } from '@/store/useAuthStore';
import { useTranslation } from '@/store/useLocaleStore';

interface Benefit {
  id: string;
  name: string;
  benefitType: string;
  description: string;
  employerContribution: number;
  employeeContribution: number;
  enrolled: boolean;
}

interface Enrollment {
  id: string;
  benefitId: string;
  benefitName: string;
  employeeId?: string;
  employeeName?: string;
  status: string;
  enrolledOn: string;
}

const money = (value: number) => new Intl.NumberFormat('vi-VN').format(value) + ' ₫';

export default function BenefitsPage() {
  const user = useAuthStore((state) => state.user);
  const { t, locale } = useTranslation();
  const isHr = user?.role === 'hr';
  const isEmployee = user?.role === 'employee';
  const client = useQueryClient();

  const [name, setName] = useState('');
  const [benefitType, setBenefitType] = useState('insurance');
  const [description, setDescription] = useState('');
  const [employerContribution, setEmployerContribution] = useState('0');
  const [employeeContribution, setEmployeeContribution] = useState('0');

  const offers = useQuery({
    queryKey: ['benefits'],
    queryFn: async () => (await api.get<Benefit[]>('/benefits')).data,
  });
  const enrollments = useQuery({
    queryKey: ['benefits', 'enrollments'],
    queryFn: async () => (await api.get<Enrollment[]>(isHr ? '/benefits/enrollments' : '/benefits/me')).data,
    enabled: isHr || isEmployee,
  });

  const enroll = useMutation({
    mutationFn: async (id: string) => (await api.post(`/benefits/${id}/enroll`)).data,
    onSuccess: () => client.invalidateQueries({ queryKey: ['benefits'] }),
  });
  const create = useMutation({
    mutationFn: async () =>
      (
        await api.post('/benefits', {
          name,
          benefitType,
          description,
          employerContribution: Number(employerContribution),
          employeeContribution: Number(employeeContribution),
        })
      ).data,
    onSuccess: () => {
      setName('');
      setDescription('');
      client.invalidateQueries({ queryKey: ['benefits'] });
    },
  });
  const decide = useMutation({
    mutationFn: async ({ id, decision }: { id: string; decision: 'active' | 'rejected' }) =>
      (await api.patch(`/benefits/enrollments/${id}/decision`, { decision })).data,
    onSuccess: () => client.invalidateQueries({ queryKey: ['benefits', 'enrollments'] }),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate();
  }

  const offersPager = usePagination(offers.data ?? [], 6);
  const enrollmentsPager = usePagination(enrollments.data ?? [], 10);

  return (
    <main className="mx-auto max-w-6xl space-y-6">
      <header>
        <Link to="/" className="text-xs font-semibold text-olive-700 hover:underline dark:text-olive-300">{t('common.backHome')}</Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-olive-950 dark:text-white">{t('benefits.title')}</h1>
        <p className="mt-1 text-sm text-olive-500 dark:text-olive-400">
          {locale === 'en' ? 'Benefit plans, company contributions, and employee enrollments.' : 'Danh mục chế độ, mức đóng và trạng thái đăng ký.'}
        </p>
        <p className="mt-3 rounded-xl border border-olive-300/60 bg-olive-50 p-3 text-xs text-olive-900 dark:border-olive-500/30 dark:bg-olive-500/10 dark:text-olive-200">
          {locale === 'en'
            ? 'Active allowance plans are automatically included in monthly Payroll calculations.'
            : 'Mức đóng được quản lý theo chính sách phúc lợi; các khoản phụ cấp (allowance) đang áp dụng sẽ tự động cộng vào Bảng lương.'}
        </p>
      </header>

      {isHr && (
        <form onSubmit={submit} className="surface-card grid gap-3 p-5 md:grid-cols-3">
          <h2 className="font-bold text-olive-950 dark:text-white md:col-span-3">{locale === 'en' ? 'Add Benefit Plan' : 'Thêm chế độ phúc lợi'}</h2>
          <label className="text-sm font-medium">{locale === 'en' ? 'Plan name' : 'Tên chế độ'}
            <input required value={name} onChange={(event) => setName(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm" />
          </label>
          <label className="text-sm font-medium">{locale === 'en' ? 'Category' : 'Nhóm'}
            <select value={benefitType} onChange={(event) => setBenefitType(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm">
              <option value="insurance">Insurance / Bảo hiểm</option>
              <option value="allowance">Allowance / Phụ cấp</option>
              <option value="development">Development / Đào tạo</option>
              <option value="wellness">Wellness / Sức khỏe</option>
              <option value="other">Other / Khác</option>
            </select>
          </label>
          <label className="text-sm font-medium">{locale === 'en' ? 'Description' : 'Mô tả'}
            <input value={description} onChange={(event) => setDescription(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm" />
          </label>
          <label className="text-sm font-medium">{locale === 'en' ? 'Employer / month' : 'Công ty đóng / tháng'}
            <input type="number" min="0" value={employerContribution} onChange={(event) => setEmployerContribution(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm" />
          </label>
          <label className="text-sm font-medium">{locale === 'en' ? 'Employee / month' : 'Nhân viên đóng / tháng'}
            <input type="number" min="0" value={employeeContribution} onChange={(event) => setEmployeeContribution(event.target.value)} className="mt-1 block w-full rounded-xl border p-2.5 text-sm" />
          </label>
          <div className="flex items-end">
            <button className="btn-olive w-full">{locale === 'en' ? 'Create Benefit' : 'Thêm phúc lợi'}</button>
          </div>
          {create.isError && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400 md:col-span-3">Unable to create benefit plan.</p>}
        </form>
      )}

      <section className="space-y-3">
        <div className="grid gap-4 md:grid-cols-2">
          {offersPager.items.map((benefit) => (
            <article key={benefit.id} className="surface-card p-5 transition hover:border-olive-500/50">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-olive-600 dark:text-olive-300">{benefit.benefitType}</span>
                  <h2 className="mt-1 text-lg font-bold text-olive-950 dark:text-white">{benefit.name}</h2>
                </div>
                {isEmployee && (
                  <button
                    disabled={benefit.enrolled || enroll.isPending}
                    onClick={() => enroll.mutate(benefit.id)}
                    className={benefit.enrolled ? 'btn-outline-olive py-1.5 text-xs' : 'btn-olive-dark py-1.5 text-xs'}
                  >
                    {benefit.enrolled ? (locale === 'en' ? 'Enrolled' : 'Đã đăng ký') : (locale === 'en' ? 'Enroll' : 'Đăng ký')}
                  </button>
                )}
              </div>
              <p className="mt-2 text-sm text-olive-500 dark:text-olive-400">{benefit.description}</p>
              <dl className="mt-4 space-y-2 border-t border-olive-100 pt-3 text-sm dark:border-olive-800">
                <div className="flex justify-between">
                  <dt className="text-olive-500 dark:text-olive-400">{locale === 'en' ? 'Employer support' : 'Công ty hỗ trợ'}</dt>
                  <dd className="font-bold tabular-nums text-olive-700 dark:text-olive-300">{money(benefit.employerContribution)} {t('common.monthSuffix')}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-olive-500 dark:text-olive-400">{locale === 'en' ? 'Employee share' : 'Nhân viên đóng'}</dt>
                  <dd className="font-semibold tabular-nums">{money(benefit.employeeContribution)} {t('common.monthSuffix')}</dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
        {offersPager.totalPages > 1 && (
          <div className="surface-card overflow-hidden">
            <Pagination
              currentPage={offersPager.page}
              totalPages={offersPager.totalPages}
              totalItems={offersPager.totalItems}
              pageSize={offersPager.pageSize}
              startItem={offersPager.startItem}
              endItem={offersPager.endItem}
              onPageChange={offersPager.setPage}
              onPageSizeChange={offersPager.setPageSize}
              pageSizeOptions={[6, 12, 24]}
              itemLabel={t('pagination.benefits')}
            />
          </div>
        )}
      </section>

      {(isHr || isEmployee) && (
        <section className="surface-card overflow-hidden">
          <h2 className="border-b border-olive-100 p-5 font-bold text-olive-950 dark:border-olive-700 dark:text-white">
            {isHr ? `${locale === 'en' ? 'Enrollment Approvals' : 'Duyệt đăng ký phúc lợi'} (${enrollments.data?.length ?? 0})` : `${locale === 'en' ? 'My Enrollments' : 'Phúc lợi đã đăng ký'} (${enrollments.data?.length ?? 0})`}
          </h2>
          {enrollmentsPager.items.map((item) => (
            <article key={item.id} className="flex flex-wrap items-center justify-between gap-4 border-b border-olive-100 p-5 last:border-0 dark:border-olive-800">
              <div>
                <b className="text-olive-950 dark:text-white">{item.benefitName}</b>
                {isHr && <p className="mt-1 text-xs text-olive-400">{item.employeeName} · {item.employeeId}</p>}
                <p className="mt-1 text-xs text-olive-500 dark:text-olive-400">{item.enrolledOn}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  item.status === 'active'
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                    : item.status === 'rejected'
                      ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                      : 'bg-olive-100 text-olive-800 dark:bg-olive-500/15 dark:text-olive-300'
                }`}>
                  {item.status === 'pending' ? t('status.pending') : item.status === 'active' ? t('status.active') : t('status.rejected')}
                </span>
                {isHr && item.status === 'pending' && (
                  <>
                    <button onClick={() => decide.mutate({ id: item.id, decision: 'rejected' })} className="btn-outline-olive py-1.5 text-xs">{t('common.reject')}</button>
                    <button onClick={() => decide.mutate({ id: item.id, decision: 'active' })} className="btn-olive-dark py-1.5 text-xs">{t('common.approve')}</button>
                  </>
                )}
              </div>
            </article>
          ))}
          {!enrollments.isLoading && !enrollments.data?.length && <p className="p-6 text-sm text-olive-400">No enrollments.</p>}
          <Pagination
            currentPage={enrollmentsPager.page}
            totalPages={enrollmentsPager.totalPages}
            totalItems={enrollmentsPager.totalItems}
            pageSize={enrollmentsPager.pageSize}
            startItem={enrollmentsPager.startItem}
            endItem={enrollmentsPager.endItem}
            onPageChange={enrollmentsPager.setPage}
            onPageSizeChange={enrollmentsPager.setPageSize}
            itemLabel={t('pagination.enrollments')}
          />
        </section>
      )}
      {enroll.isError && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">Unable to enroll.</p>}
    </main>
  );
}
