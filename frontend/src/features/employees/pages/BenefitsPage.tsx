import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Pagination, usePagination } from '@/components/ui/Pagination';
import api from '@/lib/axios';
import { useAuthStore } from '@/store/useAuthStore';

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
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['benefits'] });
    },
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
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <header>
        <Link to="/" className="text-sm text-indigo-700">← AI CompHub</Link>
        <h1 className="mt-3 text-2xl font-bold">Phúc lợi nhân viên</h1>
        <p className="mt-1 text-sm text-slate-500">Danh mục chế độ, mức đóng và trạng thái đăng ký.</p>
        <p className="mt-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
          Mức đóng được quản lý theo chính sách phúc lợi; các khoản phụ cấp (allowance) đang áp dụng sẽ tự động cộng vào Bảng lương.
        </p>
      </header>

      {isHr && (
        <form onSubmit={submit} className="grid gap-3 rounded-2xl border bg-white p-5 md:grid-cols-3">
          <h2 className="font-semibold md:col-span-3">Thêm chế độ phúc lợi</h2>
          <label className="text-sm">Tên chế độ
            <input required value={name} onChange={(event) => setName(event.target.value)} className="mt-1 block w-full rounded-lg border p-2" />
          </label>
          <label className="text-sm">Nhóm
            <select value={benefitType} onChange={(event) => setBenefitType(event.target.value)} className="mt-1 block w-full rounded-lg border p-2">
              <option value="insurance">Bảo hiểm</option>
              <option value="allowance">Phụ cấp</option>
              <option value="development">Đào tạo</option>
              <option value="wellness">Sức khỏe</option>
              <option value="other">Khác</option>
            </select>
          </label>
          <label className="text-sm">Mô tả
            <input value={description} onChange={(event) => setDescription(event.target.value)} className="mt-1 block w-full rounded-lg border p-2" />
          </label>
          <label className="text-sm">Công ty đóng / tháng
            <input type="number" min="0" value={employerContribution} onChange={(event) => setEmployerContribution(event.target.value)} className="mt-1 block w-full rounded-lg border p-2" />
          </label>
          <label className="text-sm">Nhân viên đóng / tháng
            <input type="number" min="0" value={employeeContribution} onChange={(event) => setEmployeeContribution(event.target.value)} className="mt-1 block w-full rounded-lg border p-2" />
          </label>
          <div className="flex items-end">
            <button className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Thêm phúc lợi</button>
          </div>
          {create.isError && <p role="alert" className="text-sm text-rose-700 md:col-span-3">Không thể tạo chế độ phúc lợi.</p>}
        </form>
      )}

      <section className="space-y-3">
        <div className="grid gap-4 md:grid-cols-2">
          {offersPager.items.map((benefit) => (
            <article key={benefit.id} className="rounded-2xl border bg-white p-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wide text-indigo-600">{benefit.benefitType}</span>
                  <h2 className="mt-1 text-lg font-semibold">{benefit.name}</h2>
                </div>
                {isEmployee && (
                  <button
                    disabled={benefit.enrolled || enroll.isPending}
                    onClick={() => enroll.mutate(benefit.id)}
                    className="rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    {benefit.enrolled ? 'Đã đăng ký' : 'Đăng ký'}
                  </button>
                )}
              </div>
              <p className="mt-2 text-sm text-slate-600">{benefit.description}</p>
              <dl className="mt-4 space-y-2 border-t pt-3 text-sm">
                <div className="flex justify-between">
                  <dt>Công ty hỗ trợ</dt>
                  <dd className="font-semibold">{money(benefit.employerContribution)} / tháng</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Nhân viên đóng</dt>
                  <dd className="font-semibold">{money(benefit.employeeContribution)} / tháng</dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
        {offersPager.totalPages > 1 && (
          <div className="overflow-hidden rounded-2xl border bg-white">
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
              itemLabel="chế độ phúc lợi"
            />
          </div>
        )}
      </section>

      {(isHr || isEmployee) && (
        <section className="overflow-hidden rounded-2xl border bg-white">
          <h2 className="border-b p-5 font-semibold">
            {isHr ? `Duyệt đăng ký phúc lợi (${enrollments.data?.length ?? 0})` : `Phúc lợi đã đăng ký (${enrollments.data?.length ?? 0})`}
          </h2>
          {enrollmentsPager.items.map((item) => (
            <article key={item.id} className="flex flex-wrap items-center justify-between gap-4 border-b p-5 last:border-0">
              <div>
                <b>{item.benefitName}</b>
                {isHr && <p className="mt-1 text-xs text-slate-500">{item.employeeName} · {item.employeeId}</p>}
                <p className="mt-1 text-sm text-slate-500">Đăng ký ngày {item.enrolledOn}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold">
                  {item.status === 'pending' ? 'Chờ duyệt' : item.status === 'active' ? 'Đang áp dụng' : 'Từ chối'}
                </span>
                {isHr && item.status === 'pending' && (
                  <>
                    <button onClick={() => decide.mutate({ id: item.id, decision: 'rejected' })} className="rounded-lg border px-3 py-2 text-xs">Từ chối</button>
                    <button onClick={() => decide.mutate({ id: item.id, decision: 'active' })} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs text-white">Duyệt</button>
                  </>
                )}
              </div>
            </article>
          ))}
          {!enrollments.isLoading && !enrollments.data?.length && <p className="p-6 text-sm text-slate-500">Chưa có đăng ký.</p>}
          <Pagination
            currentPage={enrollmentsPager.page}
            totalPages={enrollmentsPager.totalPages}
            totalItems={enrollmentsPager.totalItems}
            pageSize={enrollmentsPager.pageSize}
            startItem={enrollmentsPager.startItem}
            endItem={enrollmentsPager.endItem}
            onPageChange={enrollmentsPager.setPage}
            onPageSizeChange={enrollmentsPager.setPageSize}
            itemLabel="đăng ký phúc lợi"
          />
        </section>
      )}
      {enroll.isError && <p role="alert" className="text-sm text-rose-700">Không thể đăng ký phúc lợi.</p>}
    </main>
  );
}
