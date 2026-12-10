import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { ModalPortal } from '@/components/ui/ModalPortal';
import { Pagination, usePagination } from '@/components/ui/Pagination';
import {
  FIXED_DEPARTMENTS,
  createEmployee,
  deactivateEmployee,
  getDepartments,
  getManagedEmployees,
  importEmployees,
  inferLevelFromExperience,
  restoreEmployee,
  updateEmployee,
} from '../api/employeeAdmin';
import type { ManagedEmployee, NewEmployee, UpdateEmployeePayload } from '../api/employeeAdmin';
import { getAIMetadata } from '@/features/ai-income/api/aiSalary';
import { useTranslation } from '@/store/useLocaleStore';

const LEVEL_CHOICES = ['Fresher', 'Junior', 'Mid', 'Senior', 'Lead'];

const FALLBACK_TITLES_BY_DEPARTMENT: Record<string, string[]> = {
  Engineering: ['Junior Developer', 'Software Engineer', 'Senior Software Engineer', 'Director of Engineering'],
  'Data Platform': ['Data Analyst', 'Business Intelligence Analyst', 'Data Scientist', 'Senior Data Scientist'],
  Product: ['UX Designer', 'Product Manager', 'Project Manager', 'Senior Product Manager'],
  'Business Operations': ['Business Analyst', 'Financial Analyst', 'Marketing Manager', 'Operations Manager', 'HR Manager'],
};

const blankForm: NewEmployee = {
  fullName: '',
  email: '',
  title: 'Software Engineer',
  department: 'Engineering',
  level: 'Fresher',
  role: 'employee',
  baseSalary: 15_000_000,
  kpiScore: 80,
  softSkillScore: 4,
  yearsExperience: 0,
  certificationCount: 0,
  hireDate: new Date().toISOString().slice(0, 10),
  dependentsCount: 0,
  age: 24,
  gender: 'Male',
  educationLevel: "Bachelor's",
  jobFamily: 'Engineering',
  seniorityLevel: 2,
  simAvgHoursPerWeek: 40,
  simProjectsCompleted: 2,
  simYearsAtCompany: 0,
  simNumJobChanges: 0,
  simEmploymentType: 'Full-time',
  simWorkMode: 'Hybrid',
  simAbsenceDaysPerMonth: 0.5,
  simLocationCostLevel: 2,
  simCompanySize: '51-500',
  simIndustry: 'Technology',
  initialPassword: '',
};

function getErrorMessage(error: unknown) {
  const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    const msgs = detail
      .map((item) => (item && typeof item === 'object' && 'msg' in item ? String((item as { msg: unknown }).msg) : String(item)))
      .filter(Boolean);
    if (msgs.length) return msgs.join(' · ');
  }
  if (detail && typeof detail === 'object' && 'errors' in detail && Array.isArray(detail.errors)) {
    return detail.errors.join(' · ');
  }
  return 'Không thể lưu hồ sơ. Hãy kiểm tra dữ liệu và quyền HR.';
}

function downloadTemplate() {
  const headers = [
    'full_name', 'email', 'title', 'department', 'level', 'role', 'base_salary', 'dependents_count', 'hire_date',
    'age', 'gender', 'education_level', 'years_experience', 'kpi_score', 'soft_skill_score', 'certification_count',
    'sim_avg_hours_per_week', 'sim_projects_completed', 'sim_years_at_company', 'sim_num_job_changes',
    'sim_employment_type', 'sim_work_mode', 'sim_absence_days_per_month', 'sim_location_cost_level',
    'sim_company_size', 'sim_industry',
  ].join(',');
  const sample = [
    'Nguyen Van A', 'employee@example.com', 'Software Engineer', 'Engineering', '', 'employee', '22000000', '1',
    '2025-01-15', '28', 'Male', "Bachelor's", '3.5', '85', '4.2', '2',
    '42', '5', '1.5', '1', 'Full-time', 'Hybrid', '0.5', '2', '51-500', 'Technology',
  ].join(',');
  const csv = `\uFEFF${headers}\r\n${sample}\r\n`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'employee-import-template.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export default function EmployeeAdminPage() {
  const [form, setForm] = useState<NewEmployee>(blankForm);
  const [levelManuallyEdited, setLevelManuallyEdited] = useState(false);
  const [editing, setEditing] = useState<ManagedEmployee | null>(null);
  const [editLevelManual, setEditLevelManual] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const { t, locale } = useTranslation();

  const employees = useQuery({ queryKey: ['employees', 'admin'], queryFn: getManagedEmployees });
  const departmentsQuery = useQuery({ queryKey: ['employees', 'departments'], queryFn: getDepartments });
  const mlMetaQuery = useQuery({ queryKey: ['ai-salary', 'metadata'], queryFn: getAIMetadata });
  const mlMeta = mlMetaQuery.data;
  const deptByName = new Map((departmentsQuery.data ?? []).map((d) => [d.name, d]));

  const titlesByDepartment = mlMeta?.titlesByDepartment && Object.keys(mlMeta.titlesByDepartment).length > 0
    ? mlMeta.titlesByDepartment
    : FALLBACK_TITLES_BY_DEPARTMENT;

  const getTitlesForDepartment = (department: string): string[] => {
    const list = titlesByDepartment[department];
    if (list && list.length > 0) return list;
    return FALLBACK_TITLES_BY_DEPARTMENT[department] ?? mlMeta?.jobTitles ?? [];
  };

  const genders = mlMeta?.categories['Gender']?.length ? mlMeta.categories['Gender'] : ['Male', 'Female'];
  const eduLevels = mlMeta?.categories['Education Level']?.length
    ? mlMeta.categories['Education Level']
    : ['High School', "Bachelor's", "Master's", 'PhD'];
  const empTypes = mlMeta?.categories['sim_employment_type']?.length
    ? mlMeta.categories['sim_employment_type']
    : ['Full-time', 'Contract', 'Part-time'];
  const workModes = mlMeta?.categories['sim_work_mode']?.length
    ? mlMeta.categories['sim_work_mode']
    : ['Onsite', 'Hybrid', 'Remote'];
  const companySizes = mlMeta?.categories['sim_company_size']?.length
    ? mlMeta.categories['sim_company_size']
    : ['1-50', '51-500', '500+'];
  const industries = mlMeta?.categories['sim_industry']?.length
    ? mlMeta.categories['sim_industry']
    : ['Technology', 'Finance', 'Healthcare', 'Retail', 'Manufacturing'];

  // Keep Create form defaults aligned with loaded ML metadata categories & department titles
  useEffect(() => {
    if (!mlMeta) return;
    setForm((prev) => {
      const deptTitles = getTitlesForDepartment(prev.department);
      const nextTitle = deptTitles.includes(prev.title) ? prev.title : (deptTitles[0] ?? prev.title);
      return {
        ...prev,
        title: nextTitle,
        jobFamily: mlMeta.titleToFamily[nextTitle] ?? prev.jobFamily ?? null,
        seniorityLevel: mlMeta.titleToSeniority[nextTitle] ?? prev.seniorityLevel ?? null,
        gender: genders.includes(prev.gender ?? '') ? prev.gender : genders[0],
        educationLevel: eduLevels.includes(prev.educationLevel ?? '') ? prev.educationLevel : eduLevels[0],
        simEmploymentType: empTypes.includes(prev.simEmploymentType ?? '') ? prev.simEmploymentType : empTypes[0],
        simWorkMode: workModes.includes(prev.simWorkMode ?? '') ? prev.simWorkMode : workModes[0],
        simCompanySize: companySizes.includes(prev.simCompanySize ?? '') ? prev.simCompanySize : companySizes[0],
        simIndustry: industries.includes(prev.simIndustry ?? '') ? prev.simIndustry : industries[0],
      };
    });
  }, [mlMeta]);

  const employeesPager = usePagination(employees.data ?? [], 10);

  const create = useMutation({
    mutationFn: createEmployee,
    onSuccess: async (employee, submitted) => {
      const defaultDept = 'Engineering';
      const defaultTitles = getTitlesForDepartment(defaultDept);
      const defaultTitle = defaultTitles[0] ?? blankForm.title;
      setForm({
        ...blankForm,
        department: defaultDept,
        title: defaultTitle,
        jobFamily: mlMeta?.titleToFamily[defaultTitle] ?? blankForm.jobFamily,
        seniorityLevel: mlMeta?.titleToSeniority[defaultTitle] ?? blankForm.seniorityLevel,
        gender: genders[0] ?? blankForm.gender,
        educationLevel: eduLevels[0] ?? blankForm.educationLevel,
        simEmploymentType: empTypes[0] ?? blankForm.simEmploymentType,
        simWorkMode: workModes[0] ?? blankForm.simWorkMode,
        simCompanySize: companySizes[0] ?? blankForm.simCompanySize,
        simIndustry: industries[0] ?? blankForm.simIndustry,
      });
      setLevelManuallyEdited(false);
      setError('');
      setNotice(submitted.initialPassword
        ? `Đã tạo hồ sơ ${employee.fullName} (cấp bậc: ${employee.level}). Nhân viên có thể đăng nhập bằng email + mật khẩu hoặc Google OAuth.`
        : `Đã tạo hồ sơ ${employee.fullName} (cấp bậc: ${employee.level}). Nhân viên đăng nhập bằng Google OAuth với email này.`);
      await queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (cause) => { setNotice(''); setError(getErrorMessage(cause)); },
  });

  const saveEdit = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateEmployeePayload }) => updateEmployee(id, payload),
    onSuccess: async (employee) => {
      setEditing(null);
      setEditLevelManual(false);
      setError('');
      setNotice(`Đã cập nhật đầy đủ hồ sơ của ${employee.fullName} (cấp bậc: ${employee.level}).`);
      await queryClient.invalidateQueries({ queryKey: ['employees'] });
      await queryClient.invalidateQueries({ queryKey: ['payroll'] });
    },
    onError: (cause) => { setNotice(''); setError(getErrorMessage(cause)); },
  });

  const importFile = useMutation({
    mutationFn: importEmployees,
    onSuccess: async (result) => {
      setError('');
      setNotice(`Đã nhập ${result.createdCount} hồ sơ theo mẫu ML và tạo tài khoản tương ứng.`);
      if (fileRef.current) fileRef.current.value = '';
      await queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (cause) => { setNotice(''); setError(getErrorMessage(cause)); },
  });

  const changeEmploymentStatus = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => (active ? restoreEmployee(id) : deactivateEmployee(id)),
    onSuccess: async (employee) => {
      setError('');
      setNotice(employee.isActive
        ? `Đã khôi phục hồ sơ ${employee.fullName}. Họ cần đăng nhập lại để vào hệ thống.`
        : `Đã ghi nhận nghỉ việc cho ${employee.fullName} (ngày ${employee.terminationDate ?? 'hôm nay'}); quyền đăng nhập đã bị thu hồi và lịch sử lương vẫn được bảo toàn.`);
      await queryClient.invalidateQueries({ queryKey: ['employees'] });
      await queryClient.invalidateQueries({ queryKey: ['payroll'] });
    },
    onError: (cause) => { setNotice(''); setError(getErrorMessage(cause)); },
  });

  function updateCreateDepartment(department: string) {
    const allowedTitles = getTitlesForDepartment(department);
    const nextTitle = allowedTitles.includes(form.title) ? form.title : (allowedTitles[0] ?? '');
    setForm({
      ...form,
      department,
      title: nextTitle,
      jobFamily: mlMeta?.titleToFamily[nextTitle] ?? null,
      seniorityLevel: mlMeta?.titleToSeniority[nextTitle] ?? null,
    });
  }

  function updateCreateTitle(title: string) {
    const mappedFamily = mlMeta?.titleToFamily[title] ?? form.jobFamily ?? null;
    const mappedSeniority = mlMeta?.titleToSeniority[title] ?? form.seniorityLevel ?? null;
    setForm({ ...form, title, jobFamily: mappedFamily, seniorityLevel: mappedSeniority });
  }

  function updateCreateExperience(raw: string) {
    const years = raw === '' ? null : Math.max(0, Number(raw));
    const currentAge = form.age ?? 22;
    const nextAge = years != null && currentAge - years < 18 ? Math.min(90, Math.ceil(years + 18)) : form.age;
    const nextTenure = form.simYearsAtCompany != null && years != null ? Math.min(form.simYearsAtCompany, years) : form.simYearsAtCompany;
    setForm({
      ...form,
      yearsExperience: years,
      age: nextAge,
      simYearsAtCompany: nextTenure,
      level: levelManuallyEdited ? form.level : inferLevelFromExperience(years),
    });
  }

  function updateCreateAge(raw: string) {
    const nextAge = raw === '' ? null : Math.max(18, Math.min(90, Math.round(Number(raw))));
    const maxExp = nextAge != null ? Math.max(0, +(nextAge - 18).toFixed(1)) : null;
    const nextExp =
      form.yearsExperience != null && maxExp != null && form.yearsExperience > maxExp
        ? maxExp
        : form.yearsExperience;
    const nextTenure = form.simYearsAtCompany != null && nextExp != null ? Math.min(form.simYearsAtCompany, nextExp) : form.simYearsAtCompany;
    setForm({
      ...form,
      age: nextAge,
      yearsExperience: nextExp,
      simYearsAtCompany: nextTenure,
      level: levelManuallyEdited ? form.level : inferLevelFromExperience(nextExp),
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice('');
    setError('');
    create.mutate(form);
  }

  function submitEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    setNotice('');
    setError('');
    const payload: UpdateEmployeePayload = {
      fullName: editing.fullName,
      email: editing.email ?? undefined,
      title: editing.title,
      department: editing.department,
      level: editing.level,
      role: editing.role,
      baseSalary: editing.baseSalary,
      kpiScore: editing.kpiScore,
      softSkillScore: editing.softSkillScore ?? 4,
      yearsExperience: editing.yearsExperience,
      certificationCount: editing.certificationCount,
      hireDate: editing.hireDate || undefined,
      dependentsCount: editing.dependentsCount,
      age: editing.age,
      gender: editing.gender,
      educationLevel: editing.educationLevel,
      jobFamily: editing.jobFamily,
      seniorityLevel: editing.seniorityLevel,
      simAvgHoursPerWeek: editing.simAvgHoursPerWeek,
      simProjectsCompleted: editing.simProjectsCompleted,
      simYearsAtCompany: editing.simYearsAtCompany,
      simNumJobChanges: editing.simNumJobChanges,
      simEmploymentType: editing.simEmploymentType,
      simWorkMode: editing.simWorkMode,
      simAbsenceDaysPerMonth: editing.simAbsenceDaysPerMonth,
      simLocationCostLevel: editing.simLocationCostLevel,
      simCompanySize: editing.simCompanySize,
      simIndustry: editing.simIndustry,
    };
    saveEdit.mutate({ id: editing.id, payload });
  }

  function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setNotice('');
      setError('Hãy chọn file CSV trước khi nhập.');
      return;
    }
    setNotice('');
    setError('');
    importFile.mutate(file);
  }

  const createDeptTitles = getTitlesForDepartment(form.department);
  const editDeptTitles = editing
    ? Array.from(new Set([...(editing.title ? [editing.title] : []), ...getTitlesForDepartment(editing.department)]))
    : [];

  return (
    <main className="mx-auto max-w-7xl space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-olive-950 dark:text-white">{t('employees.title')}</h1>
        <p className="mt-1 text-sm text-olive-500 dark:text-olive-400">
          {locale === 'en'
            ? 'Manage employee records with pre-filled 19 ML defaults, department-filtered titles, and automatic career-level inference.'
            : 'Quản lý hồ sơ nhân viên đầy đủ trường thông tin và 19 đặc trưng ML mặc định, giới hạn chức danh theo phòng ban và tự động gợi ý cấp bậc theo số năm kinh nghiệm.'}
        </p>
      </header>

      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">{notice}</p>}
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">{error}</p>}

      {(departmentsQuery.data?.length ?? 0) > 0 && (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(departmentsQuery.data ?? []).map((dept) => (
            <article key={dept.id} className="surface-card p-4 transition hover:border-olive-400 dark:hover:border-olive-600">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-olive-950 dark:text-olive-50">{dept.name}</h2>
                <span className="inline-flex shrink-0 items-center rounded-full bg-olive-100 px-2.5 py-0.5 text-xs font-bold tabular-nums text-olive-800 dark:bg-olive-800 dark:text-olive-200">
                  {dept.employeeCount} NV
                </span>
              </div>
              <p className="mt-1.5 text-xs text-olive-500 dark:text-olive-400">
                {locale === 'en' ? 'Manager:' : 'Quản lý:'}{' '}
                <b className="text-olive-800 dark:text-olive-100">{dept.managerName || '—'}</b>
              </p>
            </article>
          ))}
        </section>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="surface-card p-6 xl:col-span-2">
          <h2 className="text-lg font-bold text-olive-950 dark:text-white">{t('employees.addTitle')}</h2>
          <p className="mt-1 text-xs text-olive-500 dark:text-olive-400">
            {locale === 'en'
              ? 'All HR & 19 ML fields are pre-filled with valid defaults; job titles automatically filter by department.'
              : 'Toàn bộ các trường nhân sự và 19 đặc trưng ML đã được điền sẵn giá trị mặc định chuẩn; danh sách chức danh tự động lọc theo phòng ban đã chọn.'}
          </p>
          <form onSubmit={submit} className="mt-4 space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Họ và tên
                <input required minLength={2} maxLength={160} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Gmail công ty
                <input required type="email" maxLength={255} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Mật khẩu khởi tạo (tùy chọn)
                <input type="password" autoComplete="new-password" minLength={12} maxLength={128} value={form.initialPassword ?? ''} onChange={(e) => setForm({ ...form, initialPassword: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
              </label>

              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Phòng ban (4 phòng ban cố định)
                <select required value={form.department} onChange={(e) => updateCreateDepartment(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                  {FIXED_DEPARTMENTS.map((dept) => {
                    const info = deptByName.get(dept);
                    return (
                      <option key={dept} value={dept}>
                        {dept}{info?.managerName ? ` · QL: ${info.managerName}` : ''}
                      </option>
                    );
                  })}
                </select>
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Chức danh theo phòng ban
                <select required value={form.title} onChange={(e) => updateCreateTitle(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                  {createDeptTitles.map((tItem) => <option key={tItem} value={tItem}>{tItem}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Vai trò hệ thống
                <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as NewEmployee['role'] })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                  <option value="employee">{t('role.employee')}</option>
                  <option value="manager">{t('role.manager')}</option>
                </select>
              </label>

              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Tuổi (≥ 18)
                <input type="number" min={18} max={90} step={1} value={form.age != null ? Math.round(form.age) : ''} onChange={(e) => updateCreateAge(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Giới tính
                <select value={form.gender ?? 'Male'} onChange={(e) => setForm({ ...form, gender: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                  {genders.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Trình độ học vấn
                <select value={form.educationLevel ?? "Bachelor's"} onChange={(e) => setForm({ ...form, educationLevel: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                  {eduLevels.map((ed) => <option key={ed} value={ed}>{ed}</option>)}
                </select>
              </label>

              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Số năm kinh nghiệm
                <input type="number" min={0} max={60} step="0.5" value={form.yearsExperience ?? ''} onChange={(e) => updateCreateExperience(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">
                Cấp bậc {!levelManuallyEdited && <span className="text-olive-600 dark:text-olive-300">(auto)</span>}
                <select
                  value={form.level ?? 'Fresher'}
                  onChange={(e) => { setLevelManuallyEdited(true); setForm({ ...form, level: e.target.value }); }}
                  className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal"
                >
                  {LEVEL_CHOICES.map((lvl) => <option key={lvl} value={lvl}>{lvl}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Lương cơ bản (triệu VNĐ/tháng)
                <input required type="number" min={0} max={1000} step="0.1" value={form.baseSalary / 1_000_000} onChange={(e) => setForm({ ...form, baseSalary: Math.round(Number(e.target.value) * 1_000_000) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
              </label>

              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Ngày vào làm
                <input type="date" value={form.hireDate ?? ''} onChange={(e) => setForm({ ...form, hireDate: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Số người phụ thuộc (thuế TNCN)
                <input type="number" min={0} max={20} step={1} value={form.dependentsCount} onChange={(e) => setForm({ ...form, dependentsCount: Number(e.target.value) || 0 })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">KPI / Điểm năng lực (0–5)
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <input aria-label="KPI" type="number" min={0} max={150} step="0.5" value={form.kpiScore} onChange={(e) => setForm({ ...form, kpiScore: Number(e.target.value) })} className="w-full rounded-xl border px-2.5 py-2 text-sm font-normal" />
                  <input aria-label="Điểm năng lực" type="number" min={0} max={5} step="0.1" value={form.softSkillScore} onChange={(e) => setForm({ ...form, softSkillScore: Number(e.target.value) })} className="w-full rounded-xl border px-2.5 py-2 text-sm font-normal" />
                </div>
              </label>

              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Giờ làm / tuần
                <input type="number" min={0} max={168} step="0.5" value={form.simAvgHoursPerWeek ?? 40} onChange={(e) => setForm({ ...form, simAvgHoursPerWeek: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Số dự án hoàn thành
                <input type="number" min={0} max={500} value={form.simProjectsCompleted ?? 0} onChange={(e) => setForm({ ...form, simProjectsCompleted: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Thâm niên công ty (năm)
                <input type="number" min={0} max={form.yearsExperience ?? 60} step="0.5" value={form.simYearsAtCompany ?? 0} onChange={(e) => setForm({ ...form, simYearsAtCompany: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
              </label>

              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Số lần đổi việc
                <input type="number" min={0} max={50} value={form.simNumJobChanges ?? 0} onChange={(e) => setForm({ ...form, simNumJobChanges: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Ngày vắng / tháng
                <input type="number" min={0} max={31} step="0.5" value={form.simAbsenceDaysPerMonth ?? 0} onChange={(e) => setForm({ ...form, simAbsenceDaysPerMonth: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Số chứng chỉ
                <input type="number" min={0} max={100} value={form.certificationCount ?? 0} onChange={(e) => setForm({ ...form, certificationCount: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
              </label>

              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Hình thức tuyển dụng
                <select value={form.simEmploymentType ?? 'Full-time'} onChange={(e) => setForm({ ...form, simEmploymentType: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                  {empTypes.map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Hình thức làm việc
                <select value={form.simWorkMode ?? 'Hybrid'} onChange={(e) => setForm({ ...form, simWorkMode: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                  {workModes.map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Chi phí địa phương (1–3)
                <select value={form.simLocationCostLevel ?? 2} onChange={(e) => setForm({ ...form, simLocationCostLevel: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                  <option value={1}>1 — Thấp</option>
                  <option value={2}>2 — Trung bình</option>
                  <option value={3}>3 — Cao</option>
                </select>
              </label>

              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Quy mô công ty
                <select value={form.simCompanySize ?? '51-500'} onChange={(e) => setForm({ ...form, simCompanySize: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                  {companySizes.map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Ngành nghề (Industry)
                <select value={form.simIndustry ?? 'Technology'} onChange={(e) => setForm({ ...form, simIndustry: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                  {industries.map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-olive-700 dark:text-olive-200">Nhóm nghề (Job Family)
                <input value={form.jobFamily ?? ''} onChange={(e) => setForm({ ...form, jobFamily: e.target.value || null })} placeholder="Tự suy từ chức danh" className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
              </label>
            </div>

            <button disabled={create.isPending} className="btn-olive">
              {create.isPending ? t('common.saving') : (locale === 'en' ? 'Create Employee & Account' : 'Tạo hồ sơ & tài khoản')}
            </button>
          </form>
        </section>

        <section className="surface-card p-6">
          <h2 className="text-lg font-bold text-olive-950 dark:text-white">{locale === 'en' ? 'Bulk CSV Import' : 'Nhập hàng loạt bằng CSV'}</h2>
          <p className="mt-2 text-sm text-olive-500 dark:text-olive-400">
            {locale === 'en'
              ? 'Download the ML-ready UTF-8 CSV template, fill in employee rows, and upload to provision accounts.'
              : 'Tải mẫu đã tích hợp đủ các trường ML, điền hồ sơ rồi nhập file CSV UTF-8. Để trống cột level sẽ tự động suy từ years_experience.'}
          </p>
          <button type="button" onClick={downloadTemplate} className="btn-outline-olive mt-4 w-full text-xs">
            {locale === 'en' ? 'Download CSV Template' : 'Tải file CSV mẫu (chuẩn ML)'}
          </button>
          <form onSubmit={upload} className="mt-5 space-y-3">
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="block w-full rounded-xl border p-3 text-sm" />
            <button disabled={importFile.isPending} className="btn-olive-dark w-full">
              {importFile.isPending ? '…' : (locale === 'en' ? 'Import CSV' : 'Nhập hồ sơ CSV')}
            </button>
          </form>
        </section>
      </div>

      <section className="surface-card overflow-hidden">
        <h2 className="border-b border-olive-100 p-5 font-bold text-olive-950 dark:border-olive-700 dark:text-white">
          {t('employees.listTitle', { count: employees.data?.length ?? 0 })}
        </h2>
        {employees.isError && <p role="alert" className="p-5 text-sm text-rose-600 dark:text-rose-400">Unable to load employees.</p>}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead className="table-head-olive">
              <tr>
                {[
                  'ID',
                  t('common.employee'),
                  locale === 'en' ? 'Title / Level' : 'Chức danh / Cấp bậc',
                  locale === 'en' ? 'Exp / Age' : 'Kinh nghiệm / Tuổi',
                  t('common.department'),
                  locale === 'en' ? 'Base Salary' : 'Lương cơ bản',
                  t('common.status'),
                  t('common.actions'),
                ].map((heading) => (
                  <th key={heading} className="p-4">{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-olive-100 dark:divide-olive-800">
              {employeesPager.items.map((employee) => (
                <tr key={employee.id} className="transition-colors hover:bg-olive-50/70 dark:hover:bg-olive-800/40">
                  <td className="p-4 font-mono text-xs text-olive-400">{employee.id}</td>
                  <td className="p-4">
                    <b className="text-olive-950 dark:text-white">{employee.fullName}</b>
                    <small className="block text-olive-400">{employee.email || '—'}</small>
                  </td>
                  <td className="p-4">
                    <div>{employee.title}</div>
                    <span className="mt-0.5 inline-block rounded-md bg-olive-50 px-2 py-0.5 text-xs font-semibold text-olive-800 dark:bg-olive-500/15 dark:text-olive-300">
                      {employee.level}
                    </span>
                  </td>
                  <td className="p-4 text-xs text-olive-500 tabular-nums dark:text-olive-400">
                    <div>{employee.yearsExperience ?? '—'} yrs</div>
                    <div>Age: {employee.age != null ? Math.round(employee.age) : '—'} · {employee.educationLevel ?? '—'}</div>
                  </td>
                  <td className="p-4">{employee.department}</td>
                  <td className="p-4 font-semibold tabular-nums text-olive-700 dark:text-olive-300">{new Intl.NumberFormat('vi-VN').format(employee.baseSalary)} ₫</td>
                  <td className="p-4">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${employee.isActive ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-olive-100 text-olive-500 dark:bg-olive-800 dark:text-olive-400'}`}>
                      {employee.isActive ? t('status.working') : `${t('status.left')}${employee.terminationDate ? ` (${employee.terminationDate})` : ''}`}
                    </span>
                  </td>
                  <td className="space-x-3 whitespace-nowrap p-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing({
                          ...employee,
                          age: employee.age != null ? Math.round(employee.age) : null,
                        });
                        setEditLevelManual(false);
                      }}
                      className="rounded-lg border border-moss-600/30 bg-moss-50 px-2.5 py-1 text-xs font-semibold text-moss-800 transition hover:border-moss-600 hover:bg-moss-100 dark:border-moss-500/40 dark:bg-moss-950/60 dark:text-moss-200 dark:hover:bg-moss-900"
                    >
                      {t('common.edit')}
                    </button>
                    {employee.isActive ? (
                      <button
                        disabled={changeEmploymentStatus.isPending}
                        onClick={() => {
                          if (window.confirm(`Ghi nhận nghỉ việc cho ${employee.fullName}? Quyền đăng nhập sẽ bị thu hồi; phiếu lương và lịch sử kỳ lương vẫn được bảo toàn.`)) {
                            changeEmploymentStatus.mutate({ id: employee.id, active: false });
                          }
                        }}
                        className="text-rose-600 hover:underline disabled:opacity-50 dark:text-rose-400"
                      >
                        {locale === 'en' ? 'Offboard' : 'Nghỉ việc'}
                      </button>
                    ) : (
                      <button
                        disabled={changeEmploymentStatus.isPending}
                        onClick={() => changeEmploymentStatus.mutate({ id: employee.id, active: true })}
                        className="text-emerald-600 hover:underline disabled:opacity-50 dark:text-emerald-400"
                      >
                        {locale === 'en' ? 'Restore' : 'Khôi phục'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {employees.isLoading && <p className="p-6 text-center text-sm text-olive-400">{t('common.loading')}</p>}
        {!employees.isLoading && !employees.isError && !employees.data?.length && <p className="p-6 text-center text-sm text-olive-400">No employees.</p>}
        <Pagination
          currentPage={employeesPager.page}
          totalPages={employeesPager.totalPages}
          totalItems={employeesPager.totalItems}
          pageSize={employeesPager.pageSize}
          startItem={employeesPager.startItem}
          endItem={employeesPager.endItem}
          onPageChange={employeesPager.setPage}
          onPageSizeChange={employeesPager.setPageSize}
          itemLabel={t('pagination.employees')}
        />
      </section>

      {editing && (
        <ModalPortal onClose={() => setEditing(null)}>
          <section role="dialog" aria-modal="true" className="surface-card max-h-[90vh] w-full max-w-4xl overflow-y-auto p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-olive-100 pb-4 dark:border-olive-700">
              <div>
                <h2 className="text-lg font-bold text-olive-950 dark:text-white">{t('common.edit')} · {editing.fullName}</h2>
                <p className="text-xs text-olive-400">{editing.id}</p>
              </div>
              <button type="button" onClick={() => setEditing(null)} aria-label={t('common.close')} className="rounded-lg p-2 text-olive-400 hover:bg-olive-100 dark:hover:bg-olive-800"><X size={18} /></button>
            </div>
            <form onSubmit={submitEdit} className="mt-5 space-y-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <label className="text-xs font-semibold">Họ và tên
                  <input required value={editing.fullName} onChange={(e) => setEditing({ ...editing, fullName: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
                </label>
                <label className="text-xs font-semibold">Gmail công ty
                  <input type="email" value={editing.email ?? ''} onChange={(e) => setEditing({ ...editing, email: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
                </label>
                <label className="text-xs font-semibold">Vai trò
                  <select value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value as 'employee' | 'manager' })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                    <option value="employee">{t('role.employee')}</option>
                    <option value="manager">{t('role.manager')}</option>
                  </select>
                </label>

                <label className="text-xs font-semibold">Phòng ban
                  <select
                    required
                    value={editing.department}
                    onChange={(e) => {
                      const nextDept = e.target.value;
                      const allowed = getTitlesForDepartment(nextDept);
                      const nextTitle = allowed.includes(editing.title) ? editing.title : (allowed[0] ?? editing.title);
                      setEditing({
                        ...editing,
                        department: nextDept,
                        title: nextTitle,
                        jobFamily: mlMeta?.titleToFamily[nextTitle] ?? editing.jobFamily,
                        seniorityLevel: mlMeta?.titleToSeniority[nextTitle] ?? editing.seniorityLevel,
                      });
                    }}
                    className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal"
                  >
                    {FIXED_DEPARTMENTS.map((dept) => {
                      const info = deptByName.get(dept);
                      return (
                        <option key={dept} value={dept}>
                          {dept}{info?.managerName ? ` · QL: ${info.managerName}` : ''}
                        </option>
                      );
                    })}
                  </select>
                </label>
                <label className="text-xs font-semibold">Chức danh theo phòng ban
                  <select
                    required
                    value={editing.title}
                    onChange={(e) => setEditing({
                      ...editing,
                      title: e.target.value,
                      jobFamily: mlMeta?.titleToFamily[e.target.value] ?? editing.jobFamily,
                      seniorityLevel: mlMeta?.titleToSeniority[e.target.value] ?? editing.seniorityLevel,
                    })}
                    className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal"
                  >
                    {editDeptTitles.map((tItem) => <option key={tItem} value={tItem}>{tItem}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold">Cấp bậc
                  <select value={editing.level} onChange={(e) => { setEditLevelManual(true); setEditing({ ...editing, level: e.target.value }); }} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                    {Array.from(new Set([...LEVEL_CHOICES, editing.level])).map((lvl) => <option key={lvl} value={lvl}>{lvl}</option>)}
                  </select>
                </label>

                <label className="text-xs font-semibold">Tuổi (≥ 18)
                  <input
                    type="number"
                    min={18}
                    max={90}
                    step={1}
                    value={editing.age != null ? Math.round(editing.age) : ''}
                    onChange={(e) => {
                      const nextAge = e.target.value === '' ? null : Math.max(18, Math.min(90, Math.round(Number(e.target.value))));
                      const maxExp = nextAge != null ? Math.max(0, +(nextAge - 18).toFixed(1)) : null;
                      const nextExp = editing.yearsExperience != null && maxExp != null && editing.yearsExperience > maxExp ? maxExp : editing.yearsExperience;
                      const nextTenure = editing.simYearsAtCompany != null && nextExp != null ? Math.min(editing.simYearsAtCompany, nextExp) : editing.simYearsAtCompany;
                      setEditing({
                        ...editing,
                        age: nextAge,
                        yearsExperience: nextExp,
                        simYearsAtCompany: nextTenure,
                        level: editLevelManual ? editing.level : inferLevelFromExperience(nextExp),
                      });
                    }}
                    className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal"
                  />
                </label>
                <label className="text-xs font-semibold">Giới tính
                  <select value={editing.gender ?? 'Male'} onChange={(e) => setEditing({ ...editing, gender: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                    {genders.map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold">Trình độ học vấn
                  <select value={editing.educationLevel ?? "Bachelor's"} onChange={(e) => setEditing({ ...editing, educationLevel: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                    {eduLevels.map((ed) => <option key={ed} value={ed}>{ed}</option>)}
                  </select>
                </label>

                <label className="text-xs font-semibold">Số năm kinh nghiệm
                  <input
                    type="number"
                    min={0}
                    max={60}
                    step="0.5"
                    value={editing.yearsExperience ?? ''}
                    onChange={(e) => {
                      const years = e.target.value === '' ? null : Math.max(0, Number(e.target.value));
                      const curAge = editing.age ?? 22;
                      const nextAge = years != null && curAge - years < 18 ? Math.min(90, Math.ceil(years + 18)) : editing.age;
                      const nextTenure = editing.simYearsAtCompany != null && years != null ? Math.min(editing.simYearsAtCompany, years) : editing.simYearsAtCompany;
                      setEditing({
                        ...editing,
                        yearsExperience: years,
                        age: nextAge,
                        simYearsAtCompany: nextTenure,
                        level: editLevelManual ? editing.level : inferLevelFromExperience(years),
                      });
                    }}
                    className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal"
                  />
                </label>
                <label className="text-xs font-semibold">Lương cơ bản (triệu VNĐ/tháng)
                  <input type="number" min={0} max={1000} step="0.1" value={editing.baseSalary / 1_000_000} onChange={(e) => setEditing({ ...editing, baseSalary: Math.round(Number(e.target.value) * 1_000_000) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
                </label>
                <label className="text-xs font-semibold">Ngày vào làm
                  <input type="date" value={editing.hireDate ?? ''} onChange={(e) => setEditing({ ...editing, hireDate: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
                </label>

                <label className="text-xs font-semibold">Số người phụ thuộc
                  <input type="number" min={0} max={20} value={editing.dependentsCount} onChange={(e) => setEditing({ ...editing, dependentsCount: Number(e.target.value) || 0 })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
                </label>
                <label className="text-xs font-semibold">KPI
                  <input type="number" min={0} max={150} step="0.5" value={editing.kpiScore} onChange={(e) => setEditing({ ...editing, kpiScore: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
                </label>
                <label className="text-xs font-semibold">Điểm năng lực (0–5)
                  <input type="number" min={0} max={5} step="0.1" value={editing.softSkillScore ?? 4} onChange={(e) => setEditing({ ...editing, softSkillScore: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
                </label>

                <label className="text-xs font-semibold">Giờ làm / tuần
                  <input type="number" min={0} max={168} step="0.5" value={editing.simAvgHoursPerWeek ?? 40} onChange={(e) => setEditing({ ...editing, simAvgHoursPerWeek: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
                </label>
                <label className="text-xs font-semibold">Số dự án hoàn thành
                  <input type="number" min={0} max={500} value={editing.simProjectsCompleted ?? 0} onChange={(e) => setEditing({ ...editing, simProjectsCompleted: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
                </label>
                <label className="text-xs font-semibold">Thâm niên công ty (năm)
                  <input type="number" min={0} max={60} step="0.5" value={editing.simYearsAtCompany ?? 0} onChange={(e) => setEditing({ ...editing, simYearsAtCompany: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
                </label>

                <label className="text-xs font-semibold">Số lần đổi việc
                  <input type="number" min={0} max={50} value={editing.simNumJobChanges ?? 0} onChange={(e) => setEditing({ ...editing, simNumJobChanges: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
                </label>
                <label className="text-xs font-semibold">Ngày vắng / tháng
                  <input type="number" min={0} max={31} step="0.5" value={editing.simAbsenceDaysPerMonth ?? 0} onChange={(e) => setEditing({ ...editing, simAbsenceDaysPerMonth: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
                </label>
                <label className="text-xs font-semibold">Số chứng chỉ
                  <input type="number" min={0} max={100} value={editing.certificationCount ?? 0} onChange={(e) => setEditing({ ...editing, certificationCount: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
                </label>

                <label className="text-xs font-semibold">Hình thức tuyển dụng
                  <select value={editing.simEmploymentType ?? 'Full-time'} onChange={(e) => setEditing({ ...editing, simEmploymentType: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                    {empTypes.map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold">Hình thức làm việc
                  <select value={editing.simWorkMode ?? 'Hybrid'} onChange={(e) => setEditing({ ...editing, simWorkMode: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                    {workModes.map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold">Chi phí địa phương
                  <select value={editing.simLocationCostLevel ?? 2} onChange={(e) => setEditing({ ...editing, simLocationCostLevel: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                    <option value={1}>1 — Thấp</option>
                    <option value={2}>2 — Trung bình</option>
                    <option value={3}>3 — Cao</option>
                  </select>
                </label>

                <label className="text-xs font-semibold">Quy mô công ty
                  <select value={editing.simCompanySize ?? '51-500'} onChange={(e) => setEditing({ ...editing, simCompanySize: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                    {companySizes.map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold">Ngành nghề
                  <select value={editing.simIndustry ?? 'Technology'} onChange={(e) => setEditing({ ...editing, simIndustry: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                    {industries.map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold">Nhóm nghề (Job Family)
                  <input value={editing.jobFamily ?? ''} onChange={(e) => setEditing({ ...editing, jobFamily: e.target.value || null })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
                </label>
              </div>

              <div className="flex justify-end gap-3 border-t border-olive-100 pt-4 dark:border-olive-700">
                <button type="button" onClick={() => setEditing(null)} className="btn-outline-olive">{t('common.cancel')}</button>
                <button disabled={saveEdit.isPending} className="btn-olive">
                  {saveEdit.isPending ? t('common.saving') : t('common.save')}
                </button>
              </div>
            </form>
          </section>
        </ModalPortal>
      )}
    </main>
  );
}
