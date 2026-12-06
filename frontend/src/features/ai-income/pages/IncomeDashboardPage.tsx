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
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  exportEmployeePredictionsCsv,
  exportModelReportCsv,
  exportPredictionsMLCsv,
  getAIMetadata,
  getAIModelReport,
  getHRInsights,
  getRetrainStatus,
  predictSalary,
  reloadAIModel,
  runCompanyPredictions,
  type SalaryPredictionInput,
} from '../api/aiSalary';
import { useAuthStore } from '@/store/useAuthStore';
import { decidePayrollProposal, getPayrollProposals } from '@/features/payroll/api/proposals';
import { getMyCompensation } from '@/features/payroll/api/getPaySlips';
import { getMyEmployeeProfile } from '@/features/employees/api/employeeAdmin';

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

function Employee() {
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
      const titles = meta.jobTitles.length ? meta.jobTitles : (meta.categories['Job Title'] ?? []);
      const genders = meta.categories['Gender'] ?? [];
      const edus = meta.categories['Education Level'] ?? [];
      const empTypes = meta.categories['sim_employment_type'] ?? [];
      const workModes = meta.categories['sim_work_mode'] ?? [];
      const compSizes = meta.categories['sim_company_size'] ?? [];
      const industries = meta.categories['sim_industry'] ?? [];
      return {
        ...prev,
        jobTitle: titles.includes(prev.jobTitle) ? prev.jobTitle : (titles[0] ?? prev.jobTitle),
        gender: genders.includes(prev.gender) ? prev.gender : (genders[0] ?? prev.gender),
        educationLevel: edus.includes(prev.educationLevel) ? prev.educationLevel : (edus[0] ?? prev.educationLevel),
        simEmploymentType: empTypes.includes(prev.simEmploymentType) ? prev.simEmploymentType : (empTypes[0] ?? prev.simEmploymentType),
        simWorkMode: workModes.includes(prev.simWorkMode) ? prev.simWorkMode : (workModes[0] ?? prev.simWorkMode),
        simCompanySize: compSizes.includes(prev.simCompanySize) ? prev.simCompanySize : (compSizes[0] ?? prev.simCompanySize),
        simIndustry: industries.includes(prev.simIndustry) ? prev.simIndustry : (industries[0] ?? prev.simIndustry),
      };
    });
  }, [metadataQuery.data]);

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
  const maxYearsExp = Math.max(0, Math.min(45, +(form.age - 18).toFixed(1)));
  const derivedStartAge = Math.max(18, +(form.age - form.yearsOfExperience).toFixed(1));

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
              <span className="text-slate-700">Chức danh (Job Title)</span>
              <select disabled={!modelReady} value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} className="mt-1.5 block w-full rounded-lg border px-3 py-2 text-sm disabled:bg-slate-50">
                {(meta?.jobTitles ?? []).map((title) => <option key={title} value={title}>{title}</option>)}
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
            <label className="block text-sm">
              <span className="text-slate-700">Tuổi <b className="float-right text-indigo-700">{form.age}</b></span>
              <input disabled={!modelReady} type="range" min="18" max="65" value={form.age} onChange={(e) => updateNumeric('age', +e.target.value)} className="mt-3 w-full accent-indigo-600" />
            </label>
            <label className="block text-sm sm:col-span-2">
              <span className="text-slate-700">Số năm kinh nghiệm <b className="float-right text-indigo-700">{form.yearsOfExperience} năm (Bắt đầu đi làm: {derivedStartAge} tuổi · tối thiểu 18)</b></span>
              <input disabled={!modelReady} type="range" min="0" max={maxYearsExp} step="0.5" value={Math.min(form.yearsOfExperience, maxYearsExp)} onChange={(e) => updateNumeric('yearsOfExperience', +e.target.value)} className="mt-2 w-full accent-indigo-600" />
            </label>
          </div>

          <details className="mt-4 rounded-xl border border-slate-200 p-3.5 text-sm">
            <summary className="cursor-pointer font-medium text-slate-700">Thông số bối cảnh công việc (10 trường mở rộng)</summary>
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

const initial = [
  { name: 'Nhân viên A', role: 'Senior Engineer', kpi: 92, salary: 28_000_000, proposal: 31_000_000, flag: 'Underpaid', line: 'M 2 18 L 18 13 L 34 15 L 50 8 L 66 10 L 82 3' },
  { name: 'Nhân viên B', role: 'Mid Engineer', kpi: 74, salary: 22_000_000, proposal: 19_500_000, flag: 'Overpaid', line: 'M 2 3 L 18 8 L 34 7 L 50 13 L 66 12 L 82 20' },
  { name: 'Nhân viên C', role: 'Senior Engineer', kpi: 89, salary: 29_500_000, proposal: 30_000_000, flag: 'Trong dải', line: 'M 2 15 L 18 11 L 34 13 L 50 8 L 66 9 L 82 5' },
];
function Manager({ isManager, onRequireLogin }: { isManager: boolean; onRequireLogin: () => void }) {
  const [message, setMessage] = useState('');
  const [level, setLevel] = useState('Senior');
  const rows = level === 'Senior' ? [initial[0], initial[2]] : [initial[1]];
  const action = (name: string, text: string) => {
    if (!isManager) return onRequireLogin();
    setMessage(text + name + '. Đề xuất cần được duyệt trước khi cập nhật lương.');
  };
  return (
    <div className="space-y-6">
      <div><p className="text-xs font-bold uppercase tracking-widest text-indigo-600">Manager dashboard</p><Heading title="Hiệu suất và công bằng trong nhóm" subtitle="Tổng quan nhân sự trực thuộc, xu hướng hiệu suất và đề xuất cần xem xét." /></div>
      <div className="grid gap-4 sm:grid-cols-3"><Metric title="Nhân sự trực thuộc" value={isManager ? '18' : '—'} caption={isManager ? 'Dữ liệu minh họa' : 'Đăng nhập để xem'} /><Metric title="Hiệu suất trung bình" value={isManager ? '84 / 100' : '—'} caption={isManager ? 'Dữ liệu minh họa' : 'Đăng nhập để xem'} /><Metric title="Đề xuất cần xem" value={isManager ? '5' : '—'} caption={isManager ? 'Dữ liệu minh họa' : 'Đăng nhập để xem'} /></div>
      {message && <div role="status" className="flex justify-between rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">{message}<button onClick={() => setMessage('')} aria-label="Đóng"><X size={16} /></button></div>}
      <section className="overflow-x-auto rounded-2xl border bg-white shadow-sm"><div className="flex items-center justify-between p-5"><Heading title="Team overview" subtitle={isManager ? 'Dữ liệu minh họa · đề xuất AI cần được quản lý xác minh.' : 'Dữ liệu ẩn trong chế độ khách. Đăng nhập để xem nhóm của bạn.'} /><Users className="text-indigo-600" /></div><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{['Nhân sự', 'Xu hướng', 'KPI', 'Hiện tại', 'Gợi ý AI', 'Cảnh báo', 'Thao tác'].map((x) => <th key={x} className="p-4">{x}</th>)}</tr></thead><tbody className="divide-y">{initial.map((p) => <tr key={p.name}><td className="p-4"><b>{isManager ? p.name : 'Nhân viên ẩn danh'}</b><small className="block text-slate-500">{isManager ? p.role : '—'}</small></td><td className="p-4">{isManager ? <svg viewBox="0 0 84 24" className="h-8 w-20" aria-label={'Xu hướng ' + p.name}><path d={p.line} fill="none" stroke={p.flag === 'Overpaid' ? '#f59e0b' : '#6366f1'} strokeWidth="2.5" /></svg> : '—'}</td><td className="p-4">{isManager ? p.kpi : '—'}</td><td className="p-4">{isManager ? fmt(p.salary) : masked}</td><td className="p-4 font-semibold text-indigo-700">{isManager ? fmt(p.proposal) : masked} <Tip>Ước tính minh họa, cần xác minh.</Tip></td><td className="p-4"><span className={'rounded-full px-2.5 py-1 text-xs font-semibold ' + (p.flag === 'Underpaid' ? 'bg-rose-50 text-rose-700' : p.flag === 'Overpaid' ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700')}>{isManager ? p.flag : 'Demo'}</span></td><td className="p-4">{p.flag === 'Underpaid' ? <button onClick={() => action(p.name, 'Đã ghi nhận đề xuất tăng lương cho ')} className="whitespace-nowrap rounded-lg bg-indigo-600 px-3 py-2 text-xs text-white">Đề xuất tăng lương</button> : p.flag === 'Overpaid' ? <button onClick={() => action(p.name, 'Đã ghi nhận kế hoạch cải thiện cho ')} className="whitespace-nowrap rounded-lg border border-amber-300 px-3 py-2 text-xs text-amber-900">Lập kế hoạch PIP</button> : <span className="text-slate-400">—</span>}</td></tr>)}</tbody></table></section>
      <section className="rounded-2xl border bg-white p-6 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3"><Heading title="So sánh cùng cấp bậc" subtitle={isManager ? 'Đối chiếu dữ liệu minh họa giữa các cấp bậc.' : 'Thông tin so sánh được ẩn trong chế độ khách.'} /><select value={level} onChange={(e) => setLevel(e.target.value)} className="rounded-lg border px-3 py-2"><option>Senior</option><option>Mid</option></select></div><div className="mt-4 grid gap-3 sm:grid-cols-2">{rows.map((p) => <div key={p.name} className="rounded-xl border p-4"><div className="flex justify-between"><b>{isManager ? p.name : 'Nhân viên ẩn danh'}</b><span className="text-sm">KPI {isManager ? p.kpi : '—'}</span></div><div className="mt-3 flex justify-between text-sm text-slate-500"><span>Lương</span><b className="text-slate-800">{isManager ? fmt(p.salary) : masked}</b></div><div className="mt-2 flex justify-between text-sm text-slate-500"><span>Gợi ý</span><b className="text-indigo-700">{isManager ? fmt(p.proposal) : masked}</b></div></div>)}</div></section>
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
                {filteredChanges.map((emp, idx) => (
                  <tr key={emp.predictionId}>
                    <td className="p-4 font-semibold text-slate-500">{idx + 1}</td>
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
            {!filteredChanges.length && (
              <p className="p-8 text-center text-sm text-slate-500">
                {(insights?.topChanges.length ?? 0) > 0
                  ? 'Không có nhân viên nào thuộc nhóm lọc này.'
                  : <>Chưa có kết quả dự đoán cho nhân sự. Hãy bấm <b>Chạy dự đoán AI toàn công ty</b> ở góc trên để phân tích biến động thu nhập.</>}
              </p>
            )}
          </div>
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
          {pendingProposals.map((proposal) => (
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
