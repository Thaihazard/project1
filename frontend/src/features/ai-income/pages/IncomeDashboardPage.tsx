import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BarChart3,
  BrainCircuit,
  Check,
  Download,
  GraduationCap,
  HelpCircle,
  LockKeyhole,
  Play,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Pagination, usePagination } from '@/components/ui/Pagination';
import {
  exportEmployeePredictionsCsv,
  exportModelReportCsv,
  exportPredictionsMLCsv,
  getAIMetadata,
  getAIModelReport,
  getHRInsights,
  getRetrainStatus,
  getTeamInsights,
  predictEmployeeSalary,
  predictSalary,
  reloadAIModel,
  runCompanyPredictions,
  runTeamPredictions,
  type EmployeeSinglePredictResult,
  type SalaryPredictionInput,
  type TeamMemberInsight,
} from '../api/aiSalary';
import { useAuthStore } from '@/store/useAuthStore';
import { createPayrollProposal, decidePayrollProposal, getPayrollProposals } from '@/features/payroll/api/proposals';
import { getMyCompensation } from '@/features/payroll/api/getPaySlips';
import { FIXED_DEPARTMENTS, getMyEmployeeProfile, recordEmployeeAssessment } from '@/features/employees/api/employeeAdmin';

type Role = 'employee' | 'manager' | 'hr';
const fmt = (n: number) => new Intl.NumberFormat('vi-VN').format(Math.round(n)) + ' ₫';
const fmtPredicted = (n: number, currency: string, period: string) => {
  const cur = (currency || 'VND').trim().toUpperCase();
  const suffix = period ? ` / ${period === 'year' ? 'năm' : period === 'month' ? 'tháng' : period}` : '';
  if (cur === 'VND') return new Intl.NumberFormat('vi-VN').format(Math.round(n)) + ' ₫' + suffix;
  if (cur === 'USD') return '$' + new Intl.NumberFormat('en-US').format(Math.round(n)) + suffix;
  return new Intl.NumberFormat('vi-VN').format(Math.round(n)) + (cur ? ` ${cur}` : '') + suffix;
};
const masked = '••••••••';
const Tip = ({ children }: { children: string }) => (
  <span title={children} aria-label={children} className="ml-1 inline-flex cursor-help text-slate-400">
    <HelpCircle size={14} />
  </span>
);
const Heading = ({ title, subtitle }: { title: string; subtitle: string }) => (
  <div>
    <h2 className="text-xl font-bold text-slate-900">{title}</h2>
    <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
  </div>
);
const Metric = ({ title, value, caption }: { title: string; value: string; caption: string }) => (
  <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <p className="text-sm text-slate-500">{title}</p>
    <p className="mt-3 text-2xl font-bold text-slate-900">{value}</p>
    <p className="mt-1 text-xs text-slate-500">{caption}</p>
  </article>
);

function LoginRequiredModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="login-required-title" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="rounded-xl bg-indigo-50 p-3 text-indigo-700"><LockKeyhole size={22} /></div>
          <button type="button" onClick={onClose} aria-label="Đóng" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
        </div>
        <h2 id="login-required-title" className="mt-4 text-xl font-bold text-slate-900">Đăng nhập để tiếp tục</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">Tính năng này chỉ dành cho người dùng được phân quyền. Đăng nhập để xem dữ liệu phù hợp với vai trò của bạn.</p>
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" onClick={onClose} className="rounded-lg border px-4 py-2 text-sm font-semibold text-slate-700">Để sau</button>
          <a href="/login" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Đăng nhập</a>
        </div>
      </section>
    </div>
  );
}

const FALLBACK_TITLES_BY_DEPARTMENT: Record<string, string[]> = {
  Engineering: ['Junior Developer', 'Software Engineer', 'Senior Software Engineer', 'Director of Engineering'],
  'Data Platform': ['Data Analyst', 'Business Intelligence Analyst', 'Data Scientist', 'Senior Data Scientist'],
  Product: ['UX Designer', 'Product Manager', 'Project Manager', 'Senior Product Manager'],
  'Business Operations': ['Business Analyst', 'Financial Analyst', 'Marketing Manager', 'Operations Manager', 'HR Manager'],
};

function Employee() {
  const [selectedDepartment, setSelectedDepartment] = useState<string>('Engineering');
  const [form, setForm] = useState<SalaryPredictionInput>({
    age: 29,
    gender: 'Male',
    educationLevel: "Bachelor's",
    jobTitle: '',
    yearsOfExperience: 5,
    simAvgHoursPerWeek: 40,
    simProjectsCompleted: 4,
    simYearsAtCompany: 2,
    simNumJobChanges: 1,
    simEmploymentType: 'Full-time',
    simWorkMode: 'Hybrid',
    simAbsenceDaysPerMonth: 0.5,
    simLocationCostLevel: 2,
    simCompanySize: '51-500',
    simIndustry: 'Technology',
  });
  const [profilePrefilled, setProfilePrefilled] = useState(false);
  const aiPrediction = useMutation({ mutationFn: predictSalary });
  const user = useAuthStore((state) => state.user);
  const isEmployee = user?.role === 'employee';
  const compensationQuery = useQuery({ queryKey: ['payroll', 'mine', 'compensation'], queryFn: getMyCompensation, enabled: isEmployee });
  const profileQuery = useQuery({ queryKey: ['employees', 'me'], queryFn: getMyEmployeeProfile, enabled: isEmployee });
  const metadataQuery = useQuery({ queryKey: ['ai-salary', 'metadata'], queryFn: getAIMetadata, enabled: isEmployee });

  useEffect(() => {
    const profile = profileQuery.data;
    if (!profile || profilePrefilled) return;
    if (profile.department && (FIXED_DEPARTMENTS as readonly string[]).includes(profile.department)) {
      setSelectedDepartment(profile.department);
    }
    setForm((prev) => {
      const nextAge = Math.max(18, profile.age ?? prev.age);
      const maxExp = Math.max(0, +(nextAge - 18).toFixed(1));
      const nextExp = Math.min(Math.max(0, profile.yearsExperience ?? prev.yearsOfExperience), maxExp);
      const nextTenure = Math.min(Math.max(0, profile.simYearsAtCompany ?? prev.simYearsAtCompany), nextExp);
      return {
        ...prev,
        age: nextAge,
        gender: profile.gender ?? prev.gender,
        educationLevel: profile.educationLevel ?? prev.educationLevel,
        jobTitle: profile.title || prev.jobTitle,
        yearsOfExperience: nextExp,
        simAvgHoursPerWeek: profile.simAvgHoursPerWeek ?? prev.simAvgHoursPerWeek,
        simProjectsCompleted: profile.simProjectsCompleted ?? prev.simProjectsCompleted,
        simYearsAtCompany: nextTenure,
        simNumJobChanges: profile.simNumJobChanges ?? prev.simNumJobChanges,
        simEmploymentType: profile.simEmploymentType ?? prev.simEmploymentType,
        simWorkMode: profile.simWorkMode ?? prev.simWorkMode,
        simAbsenceDaysPerMonth: profile.simAbsenceDaysPerMonth ?? prev.simAbsenceDaysPerMonth,
        simLocationCostLevel: profile.simLocationCostLevel ?? prev.simLocationCostLevel,
        simCompanySize: profile.simCompanySize ?? prev.simCompanySize,
        simIndustry: profile.simIndustry ?? prev.simIndustry,
      };
    });
    setProfilePrefilled(true);
  }, [profileQuery.data, profilePrefilled]);

  useEffect(() => {
    const meta = metadataQuery.data;
    if (!meta?.modelLoaded) return;
    setForm((prev) => {
      const deptTitles = meta.titlesByDepartment?.[selectedDepartment]?.length
        ? meta.titlesByDepartment[selectedDepartment]
        : (meta.jobTitles.length ? meta.jobTitles : (meta.categories['Job Title'] ?? []));
      const genders = meta.categories['Gender'] ?? [];
      const edus = meta.categories['Education Level'] ?? [];
      const empTypes = meta.categories['sim_employment_type'] ?? [];
      const workModes = meta.categories['sim_work_mode'] ?? [];
      const compSizes = meta.categories['sim_company_size'] ?? [];
      const industries = meta.categories['sim_industry'] ?? [];
      return {
        ...prev,
        jobTitle: deptTitles.includes(prev.jobTitle) ? prev.jobTitle : (deptTitles[0] ?? prev.jobTitle),
        gender: genders.includes(prev.gender) ? prev.gender : (genders[0] ?? prev.gender),
        educationLevel: edus.includes(prev.educationLevel) ? prev.educationLevel : (edus[0] ?? prev.educationLevel),
        simEmploymentType: empTypes.includes(prev.simEmploymentType) ? prev.simEmploymentType : (empTypes[0] ?? prev.simEmploymentType),
        simWorkMode: workModes.includes(prev.simWorkMode) ? prev.simWorkMode : (workModes[0] ?? prev.simWorkMode),
        simCompanySize: compSizes.includes(prev.simCompanySize) ? prev.simCompanySize : (compSizes[0] ?? prev.simCompanySize),
        simIndustry: industries.includes(prev.simIndustry) ? prev.simIndustry : (industries[0] ?? prev.simIndustry),
      };
    });
  }, [metadataQuery.data, selectedDepartment]);

  if (!isEmployee) {
    return (
      <section className="rounded-3xl border border-indigo-100 bg-white p-8 shadow-sm sm:p-12">
        <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600">Employee portal</p>
        <h2 className="mt-3 text-3xl font-bold text-slate-900">Chào bạn</h2>
        <p className="mt-3 max-w-2xl text-slate-600">Đăng nhập bằng tài khoản nhân viên để xem phiếu lương và dự báo thu nhập cá nhân.</p>
        <a href="/login" className="mt-6 inline-flex rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white">Đăng nhập</a>
      </section>
    );
  }
  if (compensationQuery.isLoading) return <p role="status" className="rounded-2xl border bg-white p-6 text-sm text-slate-600">Đang tải thông tin nhân sự và lương của bạn…</p>;
  if (compensationQuery.isError || !compensationQuery.data) return <p role="alert" className="rounded-2xl border bg-rose-50 p-6 text-sm text-rose-700">Không tải được thông tin tổng quan. Hãy tải lại trang hoặc kiểm tra backend.</p>;

  const compensation = compensationQuery.data;
  const paySlip = compensation.latestPayslip;
  const base = paySlip?.grossSalary ?? compensation.baseSalary;
  const meta = metadataQuery.data;
  const modelReady = Boolean(meta?.serviceAvailable && meta?.modelLoaded);

  const derivedFamily = meta?.titleToFamily[form.jobTitle];
  const derivedSeniority = meta?.titleToSeniority[form.jobTitle];
  const departmentJobTitles = meta?.titlesByDepartment?.[selectedDepartment]?.length
    ? meta.titlesByDepartment[selectedDepartment]
    : (FALLBACK_TITLES_BY_DEPARTMENT[selectedDepartment] ?? meta?.jobTitles ?? []);
  const maxYearsExp = Math.max(0, +(form.age - 18).toFixed(1));
  const derivedStartAge = Math.max(18, +(form.age - form.yearsOfExperience).toFixed(1));

  const handleDepartmentChange = (nextDepartment: string) => {
    setSelectedDepartment(nextDepartment);
    const allowedTitles = meta?.titlesByDepartment?.[nextDepartment]?.length
      ? meta.titlesByDepartment[nextDepartment]
      : (FALLBACK_TITLES_BY_DEPARTMENT[nextDepartment] ?? meta?.jobTitles ?? []);
    if (allowedTitles.length && !allowedTitles.includes(form.jobTitle)) {
      setForm((prev) => ({ ...prev, jobTitle: allowedTitles[0] }));
    }
  };

  const topContributions = (aiPrediction.data?.contributions ?? []).slice(0, 8);
  const maxAbsImpact = Math.max(...topContributions.map((c) => Math.abs(c.impact)), 0.0001);

  const updateNumeric = (key: keyof SalaryPredictionInput, val: number) => {
    setForm((prev) => {
      const next = { ...prev, [key]: val };
      if (key === 'age') {
        next.age = Math.max(18, Math.min(65, val));
        const allowedExp = Math.max(0, +(next.age - 18).toFixed(1));
        if (next.yearsOfExperience > allowedExp) next.yearsOfExperience = allowedExp;
      }
      if (key === 'yearsOfExperience') {
        const allowedExp = Math.max(0, +(next.age - 18).toFixed(1));
        next.yearsOfExperience = Math.max(0, Math.min(val, allowedExp));
      }
      if (next.simYearsAtCompany > next.yearsOfExperience) {
        next.simYearsAtCompany = next.yearsOfExperience;
      }
      return next;
    });
  };

  const errorDetail = (aiPrediction.error as { response?: { data?: { detail?: string } } } | null)?.response?.data?.detail;

  return (
    <div className="space-y-6">
      <section className="rounded-3xl bg-gradient-to-br from-slate-950 via-indigo-950 to-indigo-800 p-8 text-white shadow-xl">
        <div className="text-xs font-semibold uppercase tracking-widest text-indigo-200">Cổng thông tin nhân viên · AI Salary Microservice</div>
        <h2 className="mt-4 text-3xl font-bold">Chào {compensation.employeeName}</h2>
        <p className="mt-2 text-indigo-100">{compensation.title} · {compensation.department}</p>
        <div className="mt-8 grid gap-6 sm:grid-cols-3">
          <div>
            <p className="text-xs text-indigo-200">{paySlip ? 'Tổng thu nhập kỳ gần nhất' : 'Lương cơ bản theo hồ sơ'}</p>
            <p className="mt-2 text-2xl font-bold">{fmt(base)}<small className="text-sm font-normal"> / tháng</small></p>
          </div>
          <div>
            <p className="text-xs text-indigo-200">Kỳ lương</p>
            <p className="mt-2 text-2xl font-bold">{paySlip?.payPeriodName || 'Chưa có phiếu lương'}</p>
          </div>
          <p className="flex items-center gap-2 text-sm text-indigo-100"><ShieldCheck size={18} /> Mức lương chỉ thay đổi sau khi được phê duyệt.</p>
        </div>
      </section>

      {!paySlip && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-950">
          Bạn đang xem lương cơ bản trong hồ sơ. Phiếu lương và số tiền thực nhận sẽ hiện sau khi HR tính kỳ lương. <Link to="/my-pay-slip" className="font-semibold underline">Xem thông tin lương</Link>
        </section>
      )}
      {!metadataQuery.isLoading && !modelReady && (
        <section role="status" className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
          <AlertTriangle className="mt-0.5 shrink-0 text-amber-600" size={18} />
          <div>
            <p className="font-semibold">{meta?.serviceAvailable ? 'Mô hình ML (19 đặc trưng) chưa được huấn luyện' : 'Không kết nối được tới ML Service'}</p>
            <p className="mt-1 text-xs leading-5 text-amber-900">
              {meta?.message || 'Đặt file Salary_Data.csv thật vào ml_service/archive/ và chạy `python run_pipeline.py` trong container ml_service, sau đó nạp lại mô hình.'}
            </p>
          </div>
        </section>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="rounded-2xl border bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <Heading title="Yếu tố ảnh hưởng thu nhập (SHAP)" subtitle="Đóng góp thực tế gom nhóm về 19 trường gốc trên thang log1p(Salary)." />
            <BarChart3 className="text-indigo-600" />
          </div>
          {topContributions.length > 0 ? (
            <div className="mt-6 space-y-4">
              {topContributions.map((item) => {
                const positive = item.impact >= 0;
                const width = Math.max(6, Math.round((Math.abs(item.impact) / maxAbsImpact) * 100));
                return (
                  <div key={item.field}>
                    <div className="mb-1.5 flex justify-between text-sm">
                      <span>{item.feature}<Tip>{item.explanation}</Tip></span>
                      <strong className={positive ? 'text-emerald-700' : 'text-rose-700'}>
                        {positive ? '+' : ''}{item.percentImpact.toFixed(1)}%
                      </strong>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100">
                      <div className={`h-2 rounded-full ${positive ? 'bg-emerald-500' : 'bg-rose-500'}`} style={{ width: `${width}%` }} />
                    </div>
                  </div>
                );
              })}
              <p className="mt-4 text-xs text-slate-500">
                Phương pháp: <b>{aiPrediction.data?.explanationMethod}</b>. Giá trị % là xấp xỉ từ SHAP trên thang log1p(Salary).
              </p>
            </div>
          ) : (
            <div className="mt-6 rounded-xl bg-slate-50 p-6 text-sm text-slate-600">
              {modelReady
                ? 'Chạy dự báo ở bảng bên phải để xem phân tích SHAP thực tế cho hồ sơ 19 đặc trưng của bạn.'
                : 'Biểu đồ SHAP thực tế sẽ hiển thị ngay sau khi mô hình được huấn luyện từ Salary_Data.csv.'}
            </div>
          )}
        </section>

        <section className="rounded-2xl border bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <Heading title="Dự báo lương AI (19 đặc trưng · VNĐ)" subtitle={modelReady ? `Mô hình ${meta?.modelType} · Quy đổi ${new Intl.NumberFormat('vi-VN').format(meta?.usdToVndRate ?? 26000)} ₫/USD × hệ số thị trường VN ${meta?.marketFactor ?? 0.2}.` : 'Chờ huấn luyện mô hình từ dữ liệu thật.'} />
            <SlidersHorizontal className="text-indigo-600" />
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="text-slate-700">Phòng ban (lọc chức danh)</span>
              <select disabled={!modelReady} value={selectedDepartment} onChange={(e) => handleDepartmentChange(e.target.value)} className="mt-1.5 block w-full rounded-lg border px-3 py-2 text-sm disabled:bg-slate-50">
                {FIXED_DEPARTMENTS.map((dept) => <option key={dept} value={dept}>{dept}</option>)}
              </select>
            </label>
            <label className="block text-sm">
              <span className="text-slate-700">Chức danh theo phòng ban</span>
              <select disabled={!modelReady} value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} className="mt-1.5 block w-full rounded-lg border px-3 py-2 text-sm disabled:bg-slate-50">
                {departmentJobTitles.map((title) => <option key={title} value={title}>{title}</option>)}
              </select>
              {derivedFamily && (
                <span className="mt-1 block text-xs text-slate-500">Nhóm nghề: <b>{derivedFamily}</b> · Cấp bậc ML: <b>{derivedSeniority ?? '—'}</b></span>
              )}
            </label>
            <label className="block text-sm">
              <span className="text-slate-700">Trình độ học vấn</span>
              <select disabled={!modelReady} value={form.educationLevel} onChange={(e) => setForm({ ...form, educationLevel: e.target.value })} className="mt-1.5 block w-full rounded-lg border px-3 py-2 text-sm disabled:bg-slate-50">
                {(meta?.categories['Education Level'] ?? ['High School', "Bachelor's", "Master's", 'PhD']).map((edu) => <option key={edu} value={edu}>{edu}</option>)}
              </select>
            </label>
            <label className="block text-sm">
              <span className="text-slate-700">Giới tính</span>
              <select disabled={!modelReady} value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} className="mt-1.5 block w-full rounded-lg border px-3 py-2 text-sm disabled:bg-slate-50">
                {(meta?.categories['Gender'] ?? ['Male', 'Female']).map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </label>
            <label className="block text-sm sm:col-span-2">
              <span className="text-slate-700">Tuổi <b className="float-right text-indigo-700">{form.age}</b></span>
              <input disabled={!modelReady} type="range" min="18" max="65" value={form.age} onChange={(e) => updateNumeric('age', +e.target.value)} className="mt-3 w-full accent-indigo-600" />
            </label>
            <label className="block text-sm sm:col-span-2">
              <span className="text-slate-700">Số năm kinh nghiệm <b className="float-right text-indigo-700">{form.yearsOfExperience} năm (Bắt đầu đi làm: {derivedStartAge} tuổi · tối thiểu 18)</b></span>
              <input disabled={!modelReady} type="range" min="0" max={maxYearsExp} step="0.5" value={Math.min(form.yearsOfExperience, maxYearsExp)} onChange={(e) => updateNumeric('yearsOfExperience', +e.target.value)} className="mt-2 w-full accent-indigo-600" />
            </label>
          </div>

          <details className="mt-4 rounded-xl border border-slate-200 p-3.5 text-sm">
            <summary className="cursor-pointer font-medium text-slate-700">Tùy chọn nâng cao (10 trường bối cảnh — đã điền mặc định)</summary>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="block text-xs"><span>Giờ làm / tuần ({form.simAvgHoursPerWeek}h)</span><input disabled={!modelReady} type="number" min="0" max="168" value={form.simAvgHoursPerWeek} onChange={(e) => updateNumeric('simAvgHoursPerWeek', +e.target.value)} className="mt-1 w-full rounded-lg border px-2.5 py-1.5" /></label>
              <label className="block text-xs"><span>Số dự án hoàn thành</span><input disabled={!modelReady} type="number" min="0" max="500" value={form.simProjectsCompleted} onChange={(e) => updateNumeric('simProjectsCompleted', +e.target.value)} className="mt-1 w-full rounded-lg border px-2.5 py-1.5" /></label>
              <label className="block text-xs"><span>Thâm niên tại công ty (≤ {form.yearsOfExperience} năm)</span><input disabled={!modelReady} type="number" min="0" max={form.yearsOfExperience} step="0.5" value={form.simYearsAtCompany} onChange={(e) => updateNumeric('simYearsAtCompany', Math.min(+e.target.value, form.yearsOfExperience))} className="mt-1 w-full rounded-lg border px-2.5 py-1.5" /></label>
              <label className="block text-xs"><span>Số lần đổi việc</span><input disabled={!modelReady} type="number" min="0" max="50" value={form.simNumJobChanges} onChange={(e) => updateNumeric('simNumJobChanges', +e.target.value)} className="mt-1 w-full rounded-lg border px-2.5 py-1.5" /></label>
              <label className="block text-xs"><span>Ngày vắng mặt / tháng</span><input disabled={!modelReady} type="number" min="0" max="31" step="0.5" value={form.simAbsenceDaysPerMonth} onChange={(e) => updateNumeric('simAbsenceDaysPerMonth', +e.target.value)} className="mt-1 w-full rounded-lg border px-2.5 py-1.5" /></label>
              <label className="block text-xs"><span>Mức chi phí địa phương (1–3)</span><select disabled={!modelReady} value={form.simLocationCostLevel} onChange={(e) => updateNumeric('simLocationCostLevel', +e.target.value)} className="mt-1 w-full rounded-lg border px-2.5 py-1.5"><option value={1}>1 — Thấp</option><option value={2}>2 — Trung bình</option><option value={3}>3 — Cao</option></select></label>
              <label className="block text-xs"><span>Hình thức tuyển dụng</span><select disabled={!modelReady} value={form.simEmploymentType} onChange={(e) => setForm({ ...form, simEmploymentType: e.target.value })} className="mt-1 w-full rounded-lg border px-2.5 py-1.5">{(meta?.categories['sim_employment_type'] ?? ['Full-time']).map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
              <label className="block text-xs"><span>Hình thức làm việc</span><select disabled={!modelReady} value={form.simWorkMode} onChange={(e) => setForm({ ...form, simWorkMode: e.target.value })} className="mt-1 w-full rounded-lg border px-2.5 py-1.5">{(meta?.categories['sim_work_mode'] ?? ['Hybrid']).map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
              <label className="block text-xs"><span>Quy mô công ty</span><select disabled={!modelReady} value={form.simCompanySize} onChange={(e) => setForm({ ...form, simCompanySize: e.target.value })} className="mt-1 w-full rounded-lg border px-2.5 py-1.5">{(meta?.categories['sim_company_size'] ?? ['51-500']).map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
              <label className="block text-xs"><span>Ngành nghề</span><select disabled={!modelReady} value={form.simIndustry} onChange={(e) => setForm({ ...form, simIndustry: e.target.value })} className="mt-1 w-full rounded-lg border px-2.5 py-1.5">{(meta?.categories['sim_industry'] ?? ['Technology']).map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
            </div>
          </details>

          <button
            disabled={!modelReady || aiPrediction.isPending}
            onClick={() => aiPrediction.mutate({
              ...form,
              careerStartAge: derivedStartAge,
              jobFamily: derivedFamily,
              seniorityLevel: derivedSeniority,
              currentSalary: base > 0 ? base : undefined,
            })}
            className="mt-4 w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {aiPrediction.isPending ? 'Đang gọi ML Service…' : 'Lấy dự báo từ ML Service'}
          </button>

          {aiPrediction.isError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{errorDetail || 'Không thể lấy dự báo từ backend / ML service.'}</p>}

          {aiPrediction.data && (
            <div aria-live="polite" className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50 p-4 text-xs">
              <p className="font-semibold text-indigo-900">Ước tính từ ML Service ({aiPrediction.data.modelVersion})</p>
              <p className="mt-1.5 text-xl font-bold text-indigo-950">
                {fmtPredicted(aiPrediction.data.medianSalary, aiPrediction.data.currency, aiPrediction.data.salaryPeriod)}
              </p>
              <p className="mt-1 text-indigo-800">
                Khoảng tham chiếu: {fmtPredicted(aiPrediction.data.minSalary, aiPrediction.data.currency, aiPrediction.data.salaryPeriod)} – {fmtPredicted(aiPrediction.data.maxSalary, aiPrediction.data.currency, aiPrediction.data.salaryPeriod)}
              </p>
              {aiPrediction.data.annualMedianVnd > 0 && (
                <p className="mt-1 text-slate-700">
                  Quy đổi năm: <b>{fmt(aiPrediction.data.annualMedianVnd)} / năm</b> (gốc mô hình: ${new Intl.NumberFormat('en-US').format(Math.round(aiPrediction.data.rawMedianUsd))}, tỷ giá {new Intl.NumberFormat('vi-VN').format(aiPrediction.data.usdToVndRate)} ₫/USD)
                </p>
              )}
              <p className="mt-2 text-slate-600">{aiPrediction.data.disclaimer}</p>
            </div>
          )}
        </section>
      </div>

      <section className="rounded-2xl border bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <Heading title="Lộ trình phát triển gợi ý" subtitle="Ưu tiên học tập để phát triển kỹ năng và cơ hội nghề nghiệp." />
          <GraduationCap className="text-indigo-600" />
        </div>
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          {[['Chứng chỉ PMP', 'Quản lý dự án · 8 tuần', 'Tác động dự kiến: cao'], ['Cloud architecture', 'Thiết kế hệ thống · 6 tuần', 'Tác động dự kiến: cao'], ['Mentoring', 'Năng lực dẫn dắt · 4 tuần', 'Tác động dự kiến: vừa']].map(([title, detail, impact]) => (
            <article key={title} className="rounded-xl border p-4">
              <h3 className="font-semibold">{title}</h3>
              <p className="mt-1 text-sm text-slate-500">{detail}</p>
              <p className="mt-3 text-xs font-semibold text-emerald-700">{impact}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

const MANAGER_LEVEL_FILTERS = ['Tất cả', 'Fresher', 'Junior', 'Mid', 'Senior', 'Lead'] as const;

function buildSparklinePath(values: number[]): string {
  if (!values.length) return 'M 2 12 L 82 12';
  if (values.length === 1) {
    const y = Math.max(3, Math.min(21, Math.round(22 - ((values[0] - 50) / 50) * 18)));
    return `M 2 ${y} L 82 ${y}`;
  }
  const min = Math.min(...values, 60);
  const max = Math.max(...values, 100);
  const span = Math.max(1, max - min);
  return values
    .map((val, i) => {
      const x = Math.round(2 + (i / (values.length - 1)) * 80);
      const y = Math.round(21 - ((val - min) / span) * 18);
      return `${i === 0 ? 'M' : 'L'} ${x} ${y}`;
    })
    .join(' ');
}

function Manager({ isManager, onRequireLogin }: { isManager: boolean; onRequireLogin: () => void }) {
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [level, setLevel] = useState<string>('Tất cả');
  const [proposalTarget, setProposalTarget] = useState<TeamMemberInsight | null>(null);
  const [proposalPct, setProposalPct] = useState('8');
  const [proposalReason, setProposalReason] = useState('');
  const [assessTarget, setAssessTarget] = useState<TeamMemberInsight | null>(null);
  const [assessKpi, setAssessKpi] = useState('85');
  const [assessSoft, setAssessSoft] = useState('4.2');
  const [assessNotes, setAssessNotes] = useState('');
  const [aiDetail, setAiDetail] = useState<EmployeeSinglePredictResult | null>(null);
  const [predictingEmployeeId, setPredictingEmployeeId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const teamQuery = useQuery({
    queryKey: ['ai-salary', 'team-insights'],
    queryFn: getTeamInsights,
    enabled: isManager,
  });

  const runTeamAiMutation = useMutation({
    mutationFn: runTeamPredictions,
    onSuccess: (res) => {
      queryClient.setQueryData(['ai-salary', 'team-insights'], res.insights);
      setErrorMessage('');
      setMessage(
        `Đã chạy dự đoán AI cho ${res.predictedCount}/${res.totalTeamMembers} thành viên phòng ${res.insights.department}`
        + (res.failedCount > 0 ? ` (${res.failedCount} hồ sơ lỗi dữ liệu).` : '.'),
      );
    },
    onError: (err) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setMessage('');
      setErrorMessage(detail || 'Không thể chạy dự đoán AI cho nhóm. Kiểm tra ML Service đã nạp mô hình chưa.');
    },
  });

  const runSingleAiMutation = useMutation({
    mutationFn: predictEmployeeSalary,
    onMutate: (employeeId) => {
      setPredictingEmployeeId(employeeId);
    },
    onSuccess: async (res) => {
      setAiDetail(res);
      setErrorMessage('');
      setMessage(`Đã cập nhật dự đoán AI cho ${res.employeeName}.`);
      await queryClient.invalidateQueries({ queryKey: ['ai-salary', 'team-insights'] });
    },
    onError: (err) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setMessage('');
      setErrorMessage(detail || 'Không thể dự đoán AI cho nhân viên này.');
    },
    onSettled: () => {
      setPredictingEmployeeId(null);
    },
  });

  const submitProposal = useMutation({
    mutationFn: createPayrollProposal,
    onSuccess: async () => {
      setProposalTarget(null);
      setProposalReason('');
      setErrorMessage('');
      setMessage('Đã gửi đề xuất điều chỉnh lương sang hàng đợi phê duyệt của HR.');
      await queryClient.invalidateQueries({ queryKey: ['ai-salary', 'team-insights'] });
      await queryClient.invalidateQueries({ queryKey: ['payroll', 'proposals'] });
    },
    onError: (err) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setMessage('');
      setErrorMessage(detail || 'Không gửi được đề xuất điều chỉnh lương.');
    },
  });

  const submitAssessment = useMutation({
    mutationFn: ({ id, kpiScore, softSkillScore, notes }: { id: string; kpiScore: number; softSkillScore: number; notes: string }) =>
      recordEmployeeAssessment(id, { kpiScore, softSkillScore, notes: notes || undefined }),
    onSuccess: async () => {
      setAssessTarget(null);
      setAssessNotes('');
      setErrorMessage('');
      setMessage('Đã lưu kết quả đánh giá KPI và điểm năng lực cho nhân viên.');
      await queryClient.invalidateQueries({ queryKey: ['ai-salary', 'team-insights'] });
    },
    onError: (err) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setMessage('');
      setErrorMessage(detail || 'Không lưu được đánh giá hiệu suất.');
    },
  });

  const insights = teamQuery.data;
  const members = insights?.members ?? [];
  const membersPager = usePagination(members, 10);

  if (!isManager) {
    return (
      <section className="rounded-3xl border border-indigo-100 bg-white p-8 shadow-sm sm:p-12">
        <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600">Manager dashboard</p>
        <h2 className="mt-3 text-3xl font-bold text-slate-900">Quản lý phòng ban &amp; công bằng thu nhập</h2>
        <p className="mt-3 max-w-2xl text-slate-600">Đăng nhập bằng tài khoản Quản lý để xem nhân sự trực thuộc phòng ban, duyệt nghỉ phép/OT, đánh giá KPI và gửi đề xuất điều chỉnh lương tới HR.</p>
        <button type="button" onClick={onRequireLogin} className="mt-6 inline-flex rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white">Đăng nhập</button>
      </section>
    );
  }

  if (teamQuery.isLoading) {
    return <p role="status" className="rounded-2xl border bg-white p-6 text-sm text-slate-600">Đang tải dữ liệu phòng ban của bạn…</p>;
  }
  if (teamQuery.isError || !insights) {
    return <p role="alert" className="rounded-2xl border bg-rose-50 p-6 text-sm text-rose-700">Không tải được dữ liệu nhóm. Kiểm tra tài khoản Manager đã được liên kết hồ sơ phòng ban chưa.</p>;
  }

  const levelRows = level === 'Tất cả' ? members : members.filter((m) => m.level === level);
  const totalPendingRequests = insights.pendingLeaveCount + insights.pendingOvertimeCount;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-indigo-600">Manager · Phòng ban {insights.department}</p>
          <Heading
            title={`Hiệu suất & công bằng thu nhập — ${insights.department}`}
            subtitle={`Trưởng phòng phụ trách: ${insights.managerName} · Dữ liệu thời gian thực của toàn bộ nhân sự trong phòng ban.`}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!members.length || runTeamAiMutation.isPending}
            onClick={() => runTeamAiMutation.mutate()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
          >
            <Sparkles size={15} />
            {runTeamAiMutation.isPending ? 'Đang dự đoán AI nhóm…' : 'Chạy AI dự đoán cho nhóm'}
          </button>
          <Link to="/leave" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
            Duyệt nghỉ phép &amp; OT ({totalPendingRequests})
          </Link>
          <Link to="/timekeeping" className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
            Xem chấm công nhóm
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric title="Nhân sự trực thuộc" value={String(insights.teamSize)} caption={`Phòng ban ${insights.department}`} />
        <Metric title="KPI trung bình nhóm" value={insights.teamSize ? `${insights.averageKpi.toFixed(1)} / 100` : '—'} caption="Tính từ đánh giá hiệu suất thật" />
        <Metric title="Đơn nghỉ / OT chờ duyệt" value={String(totalPendingRequests)} caption={`${insights.pendingLeaveCount} nghỉ phép · ${insights.pendingOvertimeCount} OT`} />
        <Metric title="Đề xuất lương chờ HR" value={String(insights.pendingProposalsCount)} caption={`${insights.underpaidCount} dưới dải · ${insights.inRangeCount} trong dải · ${insights.overpaidCount} vượt dải`} />
      </div>

      {message && (
        <div role="status" className="flex justify-between rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">
          <span>{message}</span>
          <button onClick={() => setMessage('')} aria-label="Đóng"><X size={16} /></button>
        </div>
      )}
      {errorMessage && (
        <div role="alert" className="flex justify-between rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
          <span>{errorMessage}</span>
          <button onClick={() => setErrorMessage('')} aria-label="Đóng"><X size={16} /></button>
        </div>
      )}

      <section className="overflow-hidden rounded-2xl border bg-white shadow-sm">
        <div className="flex items-center justify-between border-b p-5">
          <Heading title={`Nhân sự phòng ${insights.department} (${members.length})`} subtitle="Manager có thể chạy dự đoán AI cho cả phòng ban hoặc từng thành viên; đề xuất điều chỉnh lương sẽ gửi trực tiếp lên HR duyệt." />
          <Users className="shrink-0 text-indigo-600" />
        </div>
        <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              {['Nhân sự', 'Xu hướng KPI', 'KPI / Năng lực', 'Lương hiện tại', 'Gợi ý AI', 'Phân loại', 'Thao tác'].map((x) => (
                <th key={x} className="p-4">{x}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {membersPager.items.map((m) => (
              <tr key={m.employeeId}>
                <td className="p-4">
                  <b>{m.employeeName}</b>
                  <small className="block text-slate-500">{m.title} · <span className="font-semibold text-indigo-700">{m.level}</span></small>
                </td>
                <td className="p-4">
                  <svg viewBox="0 0 84 24" className="h-7 w-20" aria-label={`Xu hướng KPI ${m.employeeName}`}>
                    <path d={buildSparklinePath(m.kpiHistory)} fill="none" stroke={m.flag === 'Overpaid' ? '#f59e0b' : '#6366f1'} strokeWidth="2.5" />
                  </svg>
                </td>
                <td className="p-4">
                  <b>{m.kpiScore}</b>
                  <small className="block text-xs text-slate-500">Năng lực: {m.softSkillScore ?? '—'} / 5</small>
                </td>
                <td className="p-4">{fmt(m.currentSalary)}</td>
                <td className="p-4">
                  {m.predictedMedian != null ? (
                    <>
                      <b className="text-indigo-700">{fmt(m.predictedMedian)}</b>
                      <small className={`block text-xs ${(m.changePercent ?? 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {(m.changePercent ?? 0) >= 0 ? '+' : ''}{(m.changePercent ?? 0).toFixed(1)}%
                      </small>
                    </>
                  ) : (
                    <span className="text-xs text-slate-400">Chưa chạy AI</span>
                  )}
                </td>
                <td className="p-4">
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                    m.flag === 'Underpaid'
                      ? 'bg-rose-50 text-rose-700'
                      : m.flag === 'Overpaid'
                        ? 'bg-amber-50 text-amber-800'
                        : m.flag === 'Trong dải'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-600'
                  }`}>
                    {m.flag}
                  </span>
                </td>
                <td className="space-x-2 whitespace-nowrap p-4">
                  <button
                    type="button"
                    disabled={predictingEmployeeId === m.employeeId}
                    onClick={() => runSingleAiMutation.mutate(m.employeeId)}
                    className="rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-100 disabled:opacity-50"
                  >
                    {predictingEmployeeId === m.employeeId ? 'Đang chạy AI…' : 'Dự đoán AI'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProposalTarget(m);
                      const suggested = m.changePercent != null && m.changePercent > 0 ? Math.min(25, Math.max(3, Math.round(m.changePercent))) : 8;
                      setProposalPct(String(suggested));
                      setProposalReason('');
                    }}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    {m.hasPendingProposal ? 'Gửi thêm đề xuất' : 'Đề xuất lương'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAssessTarget(m);
                      setAssessKpi(String(m.kpiScore));
                      setAssessSoft(String(m.softSkillScore ?? 4));
                      setAssessNotes('');
                    }}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Chấm KPI
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {!members.length && <p className="p-8 text-center text-sm text-slate-500">Chưa có nhân viên nào thuộc phòng {insights.department}.</p>}
        <Pagination
          currentPage={membersPager.page}
          totalPages={membersPager.totalPages}
          totalItems={membersPager.totalItems}
          pageSize={membersPager.pageSize}
          startItem={membersPager.startItem}
          endItem={membersPager.endItem}
          onPageChange={membersPager.setPage}
          onPageSizeChange={membersPager.setPageSize}
          itemLabel="nhân viên"
        />
      </section>

      <section className="rounded-2xl border bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Heading title="So sánh cùng cấp bậc trong phòng ban" subtitle="Đối chiếu dữ liệu lương & hiệu suất thật theo 5 cấp bậc." />
          <select value={level} onChange={(e) => setLevel(e.target.value)} className="rounded-lg border bg-white px-3 py-2 text-sm">
            {MANAGER_LEVEL_FILTERS.map((lvl) => <option key={lvl} value={lvl}>{lvl}</option>)}
          </select>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {levelRows.map((p) => (
            <div key={p.employeeId} className="rounded-xl border p-4">
              <div className="flex justify-between gap-2">
                <div>
                  <b>{p.employeeName}</b>
                  <p className="text-xs text-slate-500">{p.title} · {p.level}</p>
                </div>
                <span className="text-xs font-semibold text-indigo-700">KPI {p.kpiScore}</span>
              </div>
              <div className="mt-3 flex justify-between text-sm text-slate-500"><span>Lương hiện tại</span><b className="text-slate-800">{fmt(p.currentSalary)}</b></div>
              <div className="mt-1.5 flex justify-between text-sm text-slate-500"><span>Gợi ý AI</span><b className="text-indigo-700">{p.predictedMedian != null ? fmt(p.predictedMedian) : '—'}</b></div>
            </div>
          ))}
        </div>
        {!levelRows.length && <p className="mt-4 text-sm text-slate-500">Không có nhân viên ở cấp bậc {level} trong phòng ban.</p>}
      </section>

      {proposalTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setProposalTarget(null); }}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitProposal.mutate({
                employeeId: proposalTarget.employeeId,
                proposedChangePercent: Number(proposalPct),
                reason: proposalReason,
              });
            }}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-bold">Đề xuất điều chỉnh lương · {proposalTarget.employeeName}</h3>
            <p className="text-xs text-slate-500">Lương hiện tại: <b>{fmt(proposalTarget.currentSalary)}</b>{proposalTarget.predictedMedian != null ? ` · AI tham chiếu: ${fmt(proposalTarget.predictedMedian)}` : ''}</p>
            <label className="block text-sm">Mức đề xuất thay đổi (%)
              <input required type="number" min={-50} max={100} step="0.5" value={proposalPct} onChange={(e) => setProposalPct(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" />
            </label>
            <label className="block text-sm">Lý do đề xuất gửi HR
              <textarea required minLength={4} rows={3} value={proposalReason} onChange={(e) => setProposalReason(e.target.value)} placeholder="VD: Hoàn thành xuất sắc KPI 2 kỳ liên tiếp, lương đang thấp hơn thị trường." className="mt-1 w-full rounded-lg border px-3 py-2" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setProposalTarget(null)} className="rounded-lg border px-4 py-2 text-sm">Hủy</button>
              <button disabled={submitProposal.isPending} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {submitProposal.isPending ? 'Đang gửi…' : 'Gửi HR phê duyệt'}
              </button>
            </div>
          </form>
        </div>
      )}

      {assessTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setAssessTarget(null); }}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitAssessment.mutate({
                id: assessTarget.employeeId,
                kpiScore: Number(assessKpi),
                softSkillScore: Number(assessSoft),
                notes: assessNotes,
              });
            }}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-bold">Đánh giá hiệu suất · {assessTarget.employeeName}</h3>
            <label className="block text-sm">Điểm KPI (0 – 150)
              <input required type="number" min={0} max={150} step="0.5" value={assessKpi} onChange={(e) => setAssessKpi(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" />
            </label>
            <label className="block text-sm">Điểm năng lực / kỹ năng mềm (0 – 5)
              <input required type="number" min={0} max={5} step="0.1" value={assessSoft} onChange={(e) => setAssessSoft(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" />
            </label>
            <label className="block text-sm">Nhận xét kỳ đánh giá
              <textarea rows={3} value={assessNotes} onChange={(e) => setAssessNotes(e.target.value)} placeholder="Nhận xét về kết quả công việc, đóng góp trong kỳ…" className="mt-1 w-full rounded-lg border px-3 py-2" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAssessTarget(null)} className="rounded-lg border px-4 py-2 text-sm">Hủy</button>
              <button disabled={submitAssessment.isPending} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {submitAssessment.isPending ? 'Đang lưu…' : 'Lưu đánh giá'}
              </button>
            </div>
          </form>
        </div>
      )}

      {aiDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setAiDetail(null); }}>
          <section role="dialog" aria-modal="true" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b pb-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-violet-600">Kết quả dự đoán AI · {aiDetail.prediction.modelVersion}</p>
                <h3 className="mt-1 text-lg font-bold text-slate-900">{aiDetail.employeeName}</h3>
                <p className="text-xs text-slate-500">{aiDetail.title} · {aiDetail.department}</p>
              </div>
              <button type="button" onClick={() => setAiDetail(null)} aria-label="Đóng" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-indigo-100 bg-indigo-50 p-4 text-sm">
              <div>
                <span className="text-xs text-slate-600">Lương hiện tại</span>
                <p className="mt-0.5 font-bold text-slate-900">{fmt(aiDetail.currentSalary)}</p>
              </div>
              <div>
                <span className="text-xs text-indigo-700">AI gợi ý (trung vị)</span>
                <p className="mt-0.5 font-bold text-indigo-900">{fmt(aiDetail.prediction.medianSalary)}</p>
              </div>
              <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 border-t border-indigo-100 pt-2 text-xs text-indigo-900">
                <span>Khoảng tham chiếu: <b>{fmt(aiDetail.prediction.minSalary)} – {fmt(aiDetail.prediction.maxSalary)}</b></span>
                <span className={`rounded-full px-2.5 py-0.5 font-semibold ${
                  aiDetail.flag === 'Underpaid' ? 'bg-rose-100 text-rose-700' : aiDetail.flag === 'Overpaid' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'
                }`}>
                  {aiDetail.flag}
                </span>
              </div>
            </div>

            {aiDetail.prediction.contributions.length > 0 && (
              <div className="mt-4 space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Yếu tố ảnh hưởng chính ({aiDetail.prediction.explanationMethod})</p>
                {aiDetail.prediction.contributions.slice(0, 6).map((item) => {
                  const positive = item.impact >= 0;
                  const maxImp = Math.max(...aiDetail.prediction.contributions.slice(0, 6).map((c) => Math.abs(c.impact)), 0.0001);
                  const pctWidth = Math.max(8, Math.round((Math.abs(item.impact) / maxImp) * 100));
                  return (
                    <div key={item.field}>
                      <div className="mb-1 flex justify-between text-xs">
                        <span className="text-slate-700">{item.feature}</span>
                        <strong className={positive ? 'text-emerald-700' : 'text-rose-700'}>
                          {positive ? '+' : ''}{item.percentImpact.toFixed(1)}%
                        </strong>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100">
                        <div className={`h-1.5 rounded-full ${positive ? 'bg-emerald-500' : 'bg-rose-500'}`} style={{ width: `${pctWidth}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <p className="mt-4 text-xs text-slate-500">{aiDetail.prediction.disclaimer}</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setAiDetail(null)} className="rounded-lg border px-4 py-2 text-sm font-semibold text-slate-700">Đóng</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function HrAdmin({ isHr, onRequireLogin }: { isHr: boolean; onRequireLogin: () => void }) {
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [varianceFilter, setVarianceFilter] = useState<'all' | 'Underpaid' | 'Overpaid' | 'Trong dải'>('all');
  const authenticated = isHr;
  const queryClient = useQueryClient();

  const proposalsQuery = useQuery({ queryKey: ['payroll', 'proposals'], queryFn: getPayrollProposals, enabled: authenticated });
  const metadataQuery = useQuery({ queryKey: ['ai-salary', 'metadata'], queryFn: getAIMetadata, enabled: authenticated });
  const reportQuery = useQuery({ queryKey: ['ai-salary', 'model-report'], queryFn: getAIModelReport, enabled: authenticated });
  const insightsQuery = useQuery({ queryKey: ['ai-salary', 'hr-insights'], queryFn: getHRInsights, enabled: authenticated });
  const retrainStatusQuery = useQuery({
    queryKey: ['ai-salary', 'retrain-status'],
    queryFn: getRetrainStatus,
    enabled: authenticated,
    refetchInterval: (query) => (query.state.data?.running ? 5000 : false),
  });

  const reloadMutation = useMutation({
    mutationFn: reloadAIModel,
    onSuccess: async (data) => {
      queryClient.setQueryData(['ai-salary', 'metadata'], data);
      await queryClient.invalidateQueries({ queryKey: ['ai-salary', 'model-report'] });
      setErrorMessage('');
      setMessage(data.modelLoaded ? `Đã nạp lại mô hình ML (${data.modelType}).` : (data.message ?? 'Chưa tìm thấy file best_salary_model.pkl.'));
    },
    onError: () => { setMessage(''); setErrorMessage('Không thể kết nối ML Service để nạp lại mô hình.'); },
  });

  const runBatchMutation = useMutation({
    mutationFn: runCompanyPredictions,
    onSuccess: (res) => {
      queryClient.setQueryData(['ai-salary', 'hr-insights'], res.insights);
      setErrorMessage('');
      setMessage(
        `Đã hoàn tất dự đoán AI cho ${res.predictedCount} nhân viên đang làm việc`
        + (res.failedCount > 0 ? ` (${res.failedCount} nhân viên lỗi dữ liệu).` : '.')
        + ' Đồng thời đã ghi log CSV chuẩn ML trên máy chủ.',
      );
    },
    onError: (err) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setMessage('');
      setErrorMessage(detail || 'Không thể chạy dự đoán toàn công ty. Kiểm tra ML Service đã nạp mô hình chưa.');
    },
  });

  const decisionMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approved' | 'rejected' }) => decidePayrollProposal(id, decision),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['payroll', 'proposals'] }),
    onError: () => { setMessage(''); setErrorMessage('Không thể lưu quyết định. Kiểm tra kết nối và quyền HR rồi thử lại.'); },
  });

  const mlMeta = metadataQuery.data;
  const report = reportQuery.data;
  const insights = insightsQuery.data;
  const retrainStatus = retrainStatusQuery.data;

  const pendingProposals = authenticated ? (proposalsQuery.data ?? []).filter((p) => p.status === 'pending') : [];
  const topWeights = (report?.featureImportances ?? []).slice(0, 12);
  const maxWeight = Math.max(...topWeights.map((w) => w.weightPercent), 1);
  const filteredChanges = (insights?.topChanges ?? []).filter(
    (emp) => varianceFilter === 'all' || emp.flag === varianceFilter,
  );
  const variancePager = usePagination(filteredChanges, 10);
  const proposalsPager = usePagination(pendingProposals, 10);

  useEffect(() => {
    variancePager.resetPage();
  }, [varianceFilter]);

  const handleExport = async (fn: () => Promise<void>, fallbackErr: string) => {
    if (!authenticated) return onRequireLogin();
    try {
      setErrorMessage('');
      await fn();
    } catch {
      setErrorMessage(fallbackErr);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-indigo-600">AI HR · Compensation Intelligence</p>
          <Heading
            title="Phân tích biến động thu nhập & Báo cáo trọng số mô hình"
            subtitle="Xác định nhân viên lệch khung lương mạnh nhất, phân tích trọng số ảnh hưởng của mô hình ML và xuất báo cáo CSV chi tiết."
          />
        </div>
        {authenticated && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!mlMeta?.modelLoaded || runBatchMutation.isPending}
              onClick={() => runBatchMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Play size={15} />
              {runBatchMutation.isPending ? 'Đang dự đoán toàn công ty…' : 'Chạy dự đoán AI toàn công ty'}
            </button>
            <button
              type="button"
              disabled={!insights?.topChanges.length}
              onClick={() => handleExport(exportEmployeePredictionsCsv, 'Chưa có dữ liệu dự đoán nhân viên để xuất CSV.')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Download size={15} /> Xuất CSV chi tiết nhân viên
            </button>
            <button
              type="button"
              disabled={!insights?.topChanges.length}
              onClick={() => handleExport(exportPredictionsMLCsv, 'Chưa có bản ghi dự đoán để xuất CSV ML.')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-300 bg-violet-50 px-3.5 py-2 text-sm font-semibold text-violet-800 hover:bg-violet-100 disabled:opacity-50"
            >
              <Download size={15} /> Xuất CSV log ML
            </button>
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          title="Quỹ lương cơ bản hiện tại"
          value={authenticated && insights ? fmt(insights.currentMonthlyPayroll) : masked}
          caption={authenticated && insights ? `${insights.totalActiveEmployees} nhân sự đang làm việc / tháng` : 'Đăng nhập HR để xem'}
        />
        <Metric
          title="Quỹ lương AI tham chiếu"
          value={authenticated && insights ? fmt(insights.projectedMonthlyPayroll) : masked}
          caption={
            authenticated && insights
              ? `Chênh lệch: ${insights.payrollDelta >= 0 ? '+' : ''}${fmt(insights.payrollDelta)} (${insights.predictedEmployees}/${insights.totalActiveEmployees} NV đã chạy AI)`
              : 'Đăng nhập HR để xem'
          }
        />
        <Metric
          title="Lệch khung lương (±10%)"
          value={authenticated && insights ? `${insights.underpaidCount} dưới · ${insights.overpaidCount} vượt` : '—'}
          caption={authenticated && insights ? `${insights.inRangeCount} nhân viên đang trong dải tham chiếu` : 'Đăng nhập HR để xem'}
        />
        <Metric
          title="Hiệu năng mô hình ML"
          value={authenticated && mlMeta?.modelLoaded ? `R² ${mlMeta.metrics.R2?.toFixed(3) ?? '—'}` : 'Chưa sẵn sàng'}
          caption={
            authenticated && mlMeta?.modelLoaded
              ? `${mlMeta.modelType} · ${mlMeta.trainingRows ?? 0} dòng train · 1 USD = ${new Intl.NumberFormat('vi-VN').format(mlMeta.usdToVndRate)} ₫`
              : (mlMeta?.message ?? 'Đăng nhập HR để xem')
          }
        />
      </div>

      {message && (
        <div role="status" className="flex justify-between rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">
          <span>{message}</span>
          <button onClick={() => setMessage('')} aria-label="Đóng"><X size={16} /></button>
        </div>
      )}
      {errorMessage && (
        <div role="alert" className="flex justify-between rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
          <span>{errorMessage}</span>
          <button onClick={() => setErrorMessage('')} aria-label="Đóng"><X size={16} /></button>
        </div>
      )}

      {/* Top employees with largest salary change */}
      <section className="overflow-hidden rounded-2xl border bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-5">
          <div>
            <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <TrendingUp size={18} className="text-indigo-600" />
              Nhân viên có biến động lương dự đoán lớn nhất
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Xếp hạng theo độ lệch tuyệt đối giữa lương hiện tại và mức dự đoán AI (quy đổi từ USD/năm sang VNĐ/tháng với tỷ giá {new Intl.NumberFormat('vi-VN').format(mlMeta?.usdToVndRate ?? 26000)} ₫/USD × hệ số mặt bằng VN {mlMeta?.marketFactor ?? 0.2}).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {authenticated && (
              <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
                {(
                  [
                    ['all', `Tất cả (${insights?.topChanges.length ?? 0})`],
                    ['Underpaid', `Underpaid (${insights?.underpaidCount ?? 0})`],
                    ['Overpaid', `Overpaid (${insights?.overpaidCount ?? 0})`],
                    ['Trong dải', `Trong dải (${insights?.inRangeCount ?? 0})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setVarianceFilter(key)}
                    className={`rounded-lg px-2.5 py-1 transition-colors ${
                      varianceFilter === key ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {insights?.lastRunAt && (
              <span className="text-xs text-slate-500">Cập nhật: {new Date(insights.lastRunAt).toLocaleString('vi-VN')}</span>
            )}
          </div>
        </div>
        {authenticated ? (
          <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="p-4">#</th>
                  <th className="p-4">Nhân viên</th>
                  <th className="p-4">Chức danh / Cấp bậc</th>
                  <th className="p-4">Lương hiện tại</th>
                  <th className="p-4">AI dự đoán (trung vị)</th>
                  <th className="p-4">Mức thay đổi</th>
                  <th className="p-4">Phân loại</th>
                  <th className="p-4">Yếu tố SHAP chính</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {variancePager.items.map((emp, idx) => (
                  <tr key={emp.predictionId}>
                    <td className="p-4 font-semibold text-slate-500">{(variancePager.page - 1) * variancePager.pageSize + idx + 1}</td>
                    <td className="p-4">
                      <b>{emp.employeeName}</b>
                      <small className="block text-slate-500">{emp.employeeId} · {emp.department}</small>
                    </td>
                    <td className="p-4">
                      <div>{emp.title}</div>
                      <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{emp.level}</span>
                    </td>
                    <td className="p-4">{fmt(emp.currentSalary)}</td>
                    <td className="p-4">
                      <b className="text-indigo-700">{fmt(emp.predictedMedian)}</b>
                      <small className="block text-xs text-slate-400">{fmt(emp.predictedMin)} – {fmt(emp.predictedMax)}</small>
                    </td>
                    <td className="p-4">
                      <b className={emp.changePercent >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                        {emp.changePercent >= 0 ? '+' : ''}{emp.changePercent.toFixed(1)}%
                      </b>
                      <small className="block text-xs text-slate-500">
                        {emp.changeAmount >= 0 ? '+' : ''}{fmt(emp.changeAmount)}
                      </small>
                    </td>
                    <td className="p-4">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        emp.flag === 'Underpaid'
                          ? 'bg-rose-50 text-rose-700'
                          : emp.flag === 'Overpaid'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-emerald-50 text-emerald-700'
                      }`}>
                        {emp.flag}
                      </span>
                    </td>
                    <td className="p-4 text-xs text-slate-600">
                      {emp.topFactors.length > 0 ? (
                        <ul className="space-y-0.5">
                          {emp.topFactors.map((f) => (
                            <li key={f.field}>
                              {f.feature}: <b className={f.percentImpact >= 0 ? 'text-emerald-700' : 'text-rose-700'}>{f.percentImpact >= 0 ? '+' : ''}{f.percentImpact.toFixed(1)}%</b>
                            </li>
                          ))}
                        </ul>
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!filteredChanges.length && (
            <p className="p-8 text-center text-sm text-slate-500">
              {(insights?.topChanges.length ?? 0) > 0
                ? 'Không có nhân viên nào thuộc nhóm lọc này.'
                : <>Chưa có kết quả dự đoán cho nhân sự. Hãy bấm <b>Chạy dự đoán AI toàn công ty</b> ở góc trên để phân tích biến động thu nhập.</>}
            </p>
          )}
          <Pagination
            currentPage={variancePager.page}
            totalPages={variancePager.totalPages}
            totalItems={variancePager.totalItems}
            pageSize={variancePager.pageSize}
            startItem={variancePager.startItem}
            endItem={variancePager.endItem}
            onPageChange={variancePager.setPage}
            onPageSizeChange={variancePager.setPageSize}
            itemLabel="nhân viên"
          />
          </>
        ) : (
          <p className="p-8 text-center text-sm text-slate-500">Đăng nhập bằng tài khoản HR để xem danh sách biến động thu nhập toàn công ty.</p>
        )}
      </section>

      {/* Model Global Weights Report + ML Service Operations */}
      <div className="grid gap-6 xl:grid-cols-5">
        <section className="rounded-2xl border bg-white p-6 shadow-sm xl:col-span-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <Heading
              title="Báo cáo trọng số quan trọng của mô hình"
              subtitle={report?.modelLoaded ? `Phương pháp: ${report.importanceMethod}` : 'Cần nạp mô hình ML để hiển thị trọng số các đặc trưng.'}
            />
            {authenticated && (
              <button
                type="button"
                disabled={!report?.modelLoaded}
                onClick={() => handleExport(exportModelReportCsv, 'Không thể xuất báo cáo trọng số mô hình.')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
              >
                <Download size={14} /> Xuất báo cáo trọng số (CSV)
              </button>
            )}
          </div>
          {authenticated && topWeights.length > 0 ? (
            <div className="mt-5 space-y-3">
              {topWeights.map((item) => {
                const width = Math.max(4, Math.round((item.weightPercent / maxWeight) * 100));
                return (
                  <div key={item.field}>
                    <div className="mb-1 flex justify-between text-xs sm:text-sm">
                      <span className="font-medium text-slate-800">
                        <span className="mr-2 inline-block w-5 text-slate-400">#{item.rank}</span>
                        {item.feature} <code className="ml-1 text-[11px] text-slate-400">({item.field})</code>
                      </span>
                      <strong className="text-indigo-700">{item.weightPercent.toFixed(2)}%</strong>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100">
                      <div className="h-2 rounded-full bg-gradient-to-r from-indigo-600 to-violet-500" style={{ width: `${width}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="mt-6 rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">
              {authenticated ? 'Chưa có dữ liệu trọng số. Hãy huấn luyện và nạp mô hình ML.' : 'Đăng nhập HR để xem báo cáo trọng số mô hình.'}
            </p>
          )}
        </section>

        <section className="rounded-2xl border bg-white p-6 shadow-sm xl:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <Heading title="Quản trị ML Microservice" subtitle="Trạng thái mô hình, retrain từ bảng lương và nguyên tắc phê duyệt." />
            <BrainCircuit className="shrink-0 text-violet-600" />
          </div>
          {authenticated && (
            <div className="mt-5 space-y-3 rounded-xl border bg-slate-50 p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">Trạng thái ML Service</span>
                <span className={`rounded-full px-2.5 py-0.5 font-semibold ${mlMeta?.modelLoaded ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                  {mlMeta?.modelLoaded ? `Sẵn sàng (${mlMeta.modelType})` : mlMeta?.serviceAvailable ? 'Chưa có model (.pkl)' : 'Offline'}
                </span>
              </div>
              {mlMeta?.modelLoaded && (
                <div className="space-y-1 text-slate-600">
                  <p>Holdout R²: <b>{mlMeta.metrics.R2?.toFixed(4) ?? '—'}</b> · MAE: <b>${mlMeta.metrics.MAE ? Math.round(mlMeta.metrics.MAE).toLocaleString('en-US') : '—'}</b></p>
                  <p>Dòng train: <b>{mlMeta.trainingRows ?? '—'}</b> · Quy đổi: <b>1 USD = {new Intl.NumberFormat('vi-VN').format(mlMeta.usdToVndRate)} ₫</b></p>
                </div>
              )}
              {retrainStatus && (
                <div className="rounded-lg border border-slate-200 bg-white p-3 text-slate-700">
                  <p className="font-semibold">
                    Trạng thái huấn luyện lại: {retrainStatus.running ? 'Đang chạy…' : 'Nghỉ'}
                  </p>
                  {retrainStatus.lastFinishedAt && <p className="mt-0.5 text-[11px] text-slate-500">Lần gần nhất: {new Date(retrainStatus.lastFinishedAt).toLocaleString('vi-VN')}</p>}
                  {retrainStatus.lastError && <p className="mt-1 text-[11px] text-rose-700">Lỗi: {retrainStatus.lastError}</p>}
                </div>
              )}
              {!mlMeta?.modelLoaded && mlMeta?.message && <p className="text-amber-900">{mlMeta.message}</p>}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={reloadMutation.isPending}
                  onClick={() => reloadMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
                >
                  <RefreshCw size={13} className={reloadMutation.isPending ? 'animate-spin' : ''} />
                  {reloadMutation.isPending ? 'Đang nạp lại…' : 'Nạp lại mô hình (Reload)'}
                </button>
                <Link to="/payroll" className="inline-flex items-center rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 font-semibold text-violet-800 hover:bg-violet-100">
                  Đồng bộ lương thực tế để train lại →
                </Link>
              </div>
            </div>
          )}
          <div className="mt-4 flex gap-3 rounded-xl border p-4">
            <LockKeyhole size={17} className="shrink-0 text-slate-600" />
            <p className="text-xs leading-relaxed text-slate-600">
              AI chỉ cung cấp mức tham chiếu và trọng số giải thích. Mọi điều chỉnh lương đều phải qua phê duyệt của HR và chỉ dùng Tổng thu nhập (Gross) từ kỳ lương đã duyệt để bổ sung vào <code>Salary_Data.csv</code>.
            </p>
          </div>
        </section>
      </div>

      {/* Payroll adjustment proposals approval */}
      <section className="overflow-hidden rounded-2xl border bg-white shadow-sm">
        <div className="flex items-center justify-between border-b p-5">
          <div>
            <h3 className="font-semibold">Duyệt đề xuất điều chỉnh lương</h3>
            <p className="mt-1 text-xs text-slate-500">Không có thay đổi nào được áp dụng tự động.</p>
          </div>
          <span className="rounded-full bg-amber-50 px-3 py-1 text-xs text-amber-800">{authenticated ? pendingProposals.length : '—'} chờ duyệt</span>
        </div>
        <div className="divide-y">
          {proposalsPager.items.map((proposal) => (
            <div key={proposal.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div>
                <b>{proposal.employeeName}</b>
                <p className="mt-1 text-xs text-slate-500">{proposal.department} · {proposal.reason}</p>
              </div>
              <div className="flex items-center gap-4">
                <b className="text-emerald-700">
                  +{proposal.proposedChangePercent.toFixed(1)}%
                  <small className="block text-right font-normal text-slate-400">đề xuất</small>
                </b>
                <button
                  onClick={() => decisionMutation.mutate({ id: proposal.id, decision: 'rejected' })}
                  className="rounded-lg border px-3 py-2 text-xs"
                >
                  Từ chối
                </button>
                <button
                  onClick={() => decisionMutation.mutate({ id: proposal.id, decision: 'approved' })}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs text-white"
                >
                  <Check size={14} />Phê duyệt
                </button>
              </div>
            </div>
          ))}
          {!pendingProposals.length && <p className="p-6 text-center text-sm text-slate-500">Không còn đề xuất chờ xử lý.</p>}
        </div>
        <Pagination
          currentPage={proposalsPager.page}
          totalPages={proposalsPager.totalPages}
          totalItems={proposalsPager.totalItems}
          pageSize={proposalsPager.pageSize}
          startItem={proposalsPager.startItem}
          endItem={proposalsPager.endItem}
          onPageChange={proposalsPager.setPage}
          onPageSizeChange={proposalsPager.setPageSize}
          itemLabel="đề xuất"
        />
      </section>
    </div>
  );
}

const roleLabels: Record<Role, string> = { employee: 'Nhân viên', manager: 'Quản lý', hr: 'HR / Quản trị lương' };
export default function IncomeDashboardPage() {
  const [previewRole, setPreviewRole] = useState<Role>('employee');
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const session = useAuthStore();
  const authenticated = Boolean(session.isAuthenticated && session.user);
  const activeRole = authenticated && session.user ? (session.user.role as Role) : previewRole;
  const displayedRole = roleLabels[activeRole] ?? 'Người dùng';
  const content = activeRole === 'employee'
    ? <Employee />
    : activeRole === 'manager'
      ? <Manager isManager={session.user?.role === 'manager'} onRequireLogin={() => setLoginModalOpen(true)} />
      : <HrAdmin isHr={session.user?.role === 'hr'} onRequireLogin={() => setLoginModalOpen(true)} />;

  return (
    <div className="space-y-7">
      {!authenticated ? (
        <>
          <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-white p-4 shadow-sm">
            <Link to="/" className="flex items-center gap-3">
              <span className="rounded-xl bg-indigo-600 p-2.5 text-white"><BrainCircuit size={21} /></span>
              <span><b className="block text-sm">AI CompHub</b><small className="text-slate-500">Compensation intelligence</small></span>
            </Link>
            <div className="flex items-center gap-2">
              <Link to="/login" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Đăng nhập</Link>
            </div>
          </header>
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-medium text-amber-950">Chế độ xem thử · Số liệu hiển thị là dữ liệu minh họa. Đăng nhập để truy cập đúng menu và dữ liệu theo vai trò.</div>
          <nav aria-label="Xem thử theo vai trò" className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-2xl border bg-white p-1.5 shadow-sm">
            {([['employee', 'Nhân viên'], ['manager', 'Quản lý'], ['hr', 'HR / Quản trị lương']] as [Role, string][]).map(([id, label]) => (
              <button key={id} aria-current={previewRole === id ? 'page' : undefined} onClick={() => setPreviewRole(id)} className={'whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-semibold ' + (previewRole === id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50')}>
                {label}
              </button>
            ))}
          </nav>
          <nav aria-label="Phân hệ nhân sự" className="flex flex-wrap gap-2">
            {[['/timekeeping', 'Chấm công'], ['/leave', 'Nghỉ phép & OT'], ['/contracts', 'Hợp đồng'], ['/benefits', 'Phúc lợi'], ['/payroll', 'Bảng lương']].map(([to, label]) => (
              <Link key={to} to={to} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:border-indigo-300 hover:text-indigo-700">{label}</Link>
            ))}
          </nav>
        </>
      ) : (
        <section className="rounded-2xl border border-indigo-100 bg-indigo-50 p-5">
          <p className="text-xs font-bold uppercase tracking-widest text-indigo-600">Không gian làm việc</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-950">{displayedRole}</h1>
          <p className="mt-1 text-sm text-slate-600">Menu và dữ liệu hiển thị theo quyền được cấp cho tài khoản của bạn.</p>
        </section>
      )}
      {content}
      {!authenticated && (
        <footer className="flex flex-wrap justify-between gap-2 border-t pt-5 text-xs text-slate-400">
          <span>AI CompHub · Thu nhập công bằng, quyết định minh bạch</span>
          <span className="inline-flex items-center gap-1"><ShieldCheck size={13} /> Quyết định cuối cùng thuộc về con người</span>
        </footer>
      )}
      {loginModalOpen && <LoginRequiredModal onClose={() => setLoginModalOpen(false)} />}
    </div>
  );
}
