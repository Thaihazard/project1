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
import { BrandLogo } from '@/components/ui/BrandLogo';
import { ModalPortal } from '@/components/ui/ModalPortal';
import { Pagination, usePagination } from '@/components/ui/Pagination';
import { ThemeLangControls } from '@/components/ui/ThemeLangControls';
import { computeDonutSegments, normalizePredictionAge, normalizePredictionExperience } from '@/utils/chart';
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
import { useTranslation } from '@/store/useLocaleStore';
import { createPayrollProposal, decidePayrollProposal, getPayrollProposals } from '@/features/payroll/api/proposals';
import { getMyCompensation } from '@/features/payroll/api/getPaySlips';
import { FIXED_DEPARTMENTS, getMyEmployeeProfile, recordEmployeeAssessment } from '@/features/employees/api/employeeAdmin';

type Role = 'employee' | 'manager' | 'hr';
const fmt = (n: number) => new Intl.NumberFormat('vi-VN').format(Math.round(n)) + ' ₫';
const fmtPredicted = (n: number, currency: string, period: string, locale: 'vi' | 'en') => {
  const cur = (currency || 'VND').trim().toUpperCase();
  const suffix = period
    ? ` / ${period === 'year' ? (locale === 'en' ? 'yr' : 'năm') : period === 'month' ? (locale === 'en' ? 'mo' : 'tháng') : period}`
    : '';
  if (cur === 'VND') return new Intl.NumberFormat('vi-VN').format(Math.round(n)) + ' ₫' + suffix;
  if (cur === 'USD') return '$' + new Intl.NumberFormat('en-US').format(Math.round(n)) + suffix;
  return new Intl.NumberFormat('vi-VN').format(Math.round(n)) + (cur ? ` ${cur}` : '') + suffix;
};
const masked = '••••••••';

const Tip = ({ children }: { children: string }) => (
  <span title={children} aria-label={children} className="ml-1 inline-flex cursor-help text-olive-400">
    <HelpCircle size={14} />
  </span>
);

const Heading = ({ title, subtitle }: { title: string; subtitle: string }) => (
  <div>
    <h2 className="text-xl font-bold tracking-tight text-olive-950 dark:text-olive-50">{title}</h2>
    <p className="mt-1 text-xs leading-5 text-olive-500 dark:text-olive-400 sm:text-sm">{subtitle}</p>
  </div>
);

const Metric = ({ title, value, caption }: { title: string; value: string; caption: string }) => (
  <article className="surface-card p-5 transition-colors hover:border-olive-400 dark:hover:border-olive-600">
    <p className="text-xs font-semibold uppercase tracking-wider text-olive-500 dark:text-olive-400">{title}</p>
    <p className="mt-3 text-2xl font-bold tabular-nums text-olive-950 dark:text-olive-50">{value}</p>
    <p className="mt-1.5 text-xs text-olive-500 dark:text-olive-400">{caption}</p>
  </article>
);

/** Semi-circular Olive gauge inspired by Finance Manager Admin Dashboard reference */
function SemiGauge({ value, max = 100, label, sublabel }: { value: number; max?: number; label: string; sublabel: string }) {
  const ratio = Math.max(0, Math.min(1, value / Math.max(1, max)));
  const r = 58;
  const halfCirc = Math.PI * r;
  const dashOffset = halfCirc * (1 - ratio);
  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 150 90" className="w-40" aria-label={label}>
        <path
          d="M 17 75 A 58 58 0 0 1 133 75"
          fill="none"
          className="stroke-olive-200 dark:stroke-olive-800"
          strokeWidth="10"
          strokeLinecap="round"
        />
        <path
          d="M 17 75 A 58 58 0 0 1 133 75"
          fill="none"
          className="stroke-moss-600 dark:stroke-moss-400"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={halfCirc}
          strokeDashoffset={dashOffset}
        />
        <text x="75" y="64" textAnchor="middle" className="fill-olive-950 text-2xl font-bold tabular-nums dark:fill-olive-50">
          {label}
        </text>
        <text x="75" y="81" textAnchor="middle" className="fill-olive-500 text-[10px] font-medium dark:fill-olive-400">
          {sublabel}
        </text>
      </svg>
    </div>
  );
}

/** Donut chart + horizontal breakdown bars inspired by Dept Graph in Finance Manager reference */
function PayEquityDonut({
  underpaid,
  inRange,
  overpaid,
  totalLabel,
  centerValue,
  locale,
}: {
  underpaid: number;
  inRange: number;
  overpaid: number;
  totalLabel: string;
  centerValue: string;
  locale: 'vi' | 'en';
}) {
  const r = 56;
  const meta = [
    {
      label: 'Underpaid',
      count: underpaid,
      strokeClass: 'stroke-rose-600 dark:stroke-rose-400',
      barClass: 'bg-rose-600 dark:bg-rose-400',
    },
    {
      label: locale === 'en' ? 'In Range' : 'Trong dải',
      count: inRange,
      strokeClass: 'stroke-moss-600 dark:stroke-moss-400',
      barClass: 'bg-moss-600 dark:bg-moss-400',
    },
    {
      label: 'Overpaid',
      count: overpaid,
      strokeClass: 'stroke-ochre-500 dark:stroke-ochre-400',
      barClass: 'bg-ochre-500 dark:bg-ochre-400',
    },
  ];
  const geometries = computeDonutSegments(
    meta.map((item) => item.count),
    r,
    2.5,
  );
  const segs = meta.map((item, idx) => ({ ...item, ...geometries[idx] }));

  return (
    <div className="grid items-center gap-6 md:grid-cols-12">
      <div className="flex flex-col items-center md:col-span-5">
        <svg viewBox="0 0 150 150" className="h-44 w-44" role="img" aria-label={totalLabel}>
          <circle cx="75" cy="75" r={r} fill="none" className="stroke-olive-100 dark:stroke-olive-800" strokeWidth="12" />
          <g transform="rotate(-90 75 75)">
            {segs.map((seg) =>
              seg.count > 0 ? (
                <circle
                  key={seg.label}
                  cx="75"
                  cy="75"
                  r={r}
                  fill="none"
                  className={seg.strokeClass}
                  strokeWidth="12"
                  strokeDasharray={`${seg.dashLength} ${seg.circumference}`}
                  strokeDashoffset={seg.dashOffset}
                />
              ) : null,
            )}
          </g>
          <text x="75" y="70" textAnchor="middle" className="fill-olive-500 text-[10px] font-medium dark:fill-olive-400">
            {totalLabel}
          </text>
          <text x="75" y="88" textAnchor="middle" className="fill-olive-950 text-sm font-bold tabular-nums dark:fill-olive-50">
            {centerValue}
          </text>
        </svg>
      </div>
      <div className="space-y-4 md:col-span-7">
        {segs.map((seg) => (
          <div key={seg.label}>
            <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
              <span className="inline-flex items-center gap-2 text-olive-800 dark:text-olive-100">
                <span className={`inline-block h-2.5 w-2.5 rounded-full ${seg.barClass}`} aria-hidden="true" />
                {seg.label} ({seg.count})
              </span>
              <span className="tabular-nums text-olive-600 dark:text-olive-300">{seg.displayPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-olive-100 dark:bg-olive-800">
              <div
                className={`h-2 rounded-full transition-all duration-300 ${seg.barClass}`}
                style={{ width: `${seg.count > 0 ? Math.max(2, seg.exactPct) : 0}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function LoginRequiredModal({ onClose }: { onClose: () => void }) {
  const { locale } = useTranslation();
  return (
    <ModalPortal onClose={onClose}>
      <section role="dialog" aria-modal="true" aria-labelledby="login-required-title" className="surface-card w-full max-w-md p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="rounded-xl bg-olive-100 p-3 text-olive-700 dark:bg-olive-800 dark:text-olive-200"><LockKeyhole size={22} /></div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-olive-400 hover:bg-olive-100 dark:hover:bg-olive-800"><X size={18} /></button>
        </div>
        <h2 id="login-required-title" className="mt-4 text-xl font-bold text-olive-950 dark:text-olive-50">
          {locale === 'en' ? 'Sign in to continue' : 'Đăng nhập để tiếp tục'}
        </h2>
        <p className="mt-2 text-sm leading-6 text-olive-500 dark:text-olive-400">
          {locale === 'en'
            ? 'This workspace requires an authorized account. Sign in to view data tailored to your role.'
            : 'Tính năng này chỉ dành cho người dùng được phân quyền. Đăng nhập để xem dữ liệu phù hợp với vai trò của bạn.'}
        </p>
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" onClick={onClose} className="btn-outline-olive">{locale === 'en' ? 'Later' : 'Để sau'}</button>
          <a href="/login" className="btn-olive">{locale === 'en' ? 'Sign In' : 'Đăng nhập'}</a>
        </div>
      </section>
    </ModalPortal>
  );
}

const FALLBACK_TITLES_BY_DEPARTMENT: Record<string, string[]> = {
  Engineering: ['Junior Developer', 'Software Engineer', 'Senior Software Engineer', 'Director of Engineering'],
  'Data Platform': ['Data Analyst', 'Business Intelligence Analyst', 'Data Scientist', 'Senior Data Scientist'],
  Product: ['UX Designer', 'Product Manager', 'Project Manager', 'Senior Product Manager'],
  'Business Operations': ['Business Analyst', 'Financial Analyst', 'Marketing Manager', 'Operations Manager', 'HR Manager'],
};

function Employee() {
  const { t, locale } = useTranslation();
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
      const nextAge = normalizePredictionAge(profile.age, prev.age);
      const nextExp = normalizePredictionExperience(profile.yearsExperience, nextAge, prev.yearsOfExperience);
      const nextTenure = Math.min(Math.max(0, Math.round((profile.simYearsAtCompany ?? prev.simYearsAtCompany) * 2) / 2), nextExp);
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
      <section className="surface-card p-8 sm:p-12">
        <p className="text-xs font-bold uppercase tracking-widest text-olive-600 dark:text-olive-400">Employee portal</p>
        <h2 className="mt-3 text-3xl font-bold text-olive-950 dark:text-olive-50">{locale === 'en' ? 'Welcome' : 'Chào bạn'}</h2>
        <a href="/login" className="btn-olive mt-6">{t('login.submitBtn')}</a>
      </section>
    );
  }
  if (compensationQuery.isLoading) return <p role="status" className="surface-card p-6 text-sm text-olive-500">{t('common.loading')}</p>;
  if (compensationQuery.isError || !compensationQuery.data) return <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">{locale === 'en' ? 'Unable to load overview.' : 'Không tải được thông tin tổng quan.'}</p>;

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
        next.age = normalizePredictionAge(val, prev.age);
        next.yearsOfExperience = normalizePredictionExperience(next.yearsOfExperience, next.age, prev.yearsOfExperience);
      }
      if (key === 'yearsOfExperience') {
        next.yearsOfExperience = normalizePredictionExperience(val, next.age, prev.yearsOfExperience);
      }
      if (next.simYearsAtCompany > next.yearsOfExperience) {
        next.simYearsAtCompany = next.yearsOfExperience;
      }
      return next;
    });
  };

  const errorDetail = (aiPrediction.error as { response?: { data?: { detail?: string } } } | null)?.response?.data?.detail;
  const kpiVal = profileQuery.data?.kpiScore ?? 85;

  return (
    <div className="space-y-6">
      {/* Top Bento Row (Finance Manager Admin Dashboard style) */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="surface-card flex flex-wrap items-center justify-between gap-6 p-6 lg:col-span-8">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold uppercase tracking-widest text-olive-500 dark:text-olive-400">{t('dash.empPortal')}</p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-olive-950 dark:text-olive-50">{t('dash.empGreeting', { name: compensation.employeeName })}</h2>
            <p className="mt-1 text-sm text-olive-500 dark:text-olive-400">{compensation.title} · <b className="text-olive-700 dark:text-olive-200">{compensation.department}</b></p>
            <div className="mt-5 grid grid-cols-2 gap-4 border-t border-olive-100 pt-4 dark:border-olive-800">
              <div>
                <p className="text-xs text-olive-500 dark:text-olive-400">{paySlip ? t('dash.empLatestGross') : t('dash.empBaseSalary')}</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-olive-950 dark:text-olive-50">{fmt(base)}</p>
              </div>
              <div>
                <p className="text-xs text-olive-500 dark:text-olive-400">{t('dash.empPayPeriod')}</p>
                <p className="mt-1 text-lg font-bold text-olive-800 dark:text-olive-200">{paySlip?.payPeriodName || t('dash.empNoSlip')}</p>
              </div>
            </div>
          </div>
          <div className="shrink-0">
            <SemiGauge value={kpiVal} max={100} label={String(Math.round(kpiVal))} sublabel="KPI / 100" />
          </div>
        </section>

        <section className="surface-card flex flex-col justify-between p-6 lg:col-span-4">
          <div>
            <h3 className="text-base font-bold text-olive-950 dark:text-olive-50">
              {locale === 'en' ? 'Compensation Governance' : 'Chính sách minh bạch'}
            </h3>
            <p className="mt-2 text-xs leading-6 text-olive-500 dark:text-olive-400">
              {locale === 'en'
                ? 'AI benchmarks are reference ranges built from 19 features. All adjustments require formal Manager & HR approval.'
                : 'Mức lương AI là khung tham chiếu từ 19 đặc trưng. Mọi điều chỉnh thu nhập chỉ có hiệu lực sau khi Quản lý và HR phê duyệt.'}
            </p>
          </div>
          <Link to="/my-pay-slip" className="mt-4 inline-flex items-center text-xs font-bold text-olive-700 underline hover:text-olive-900 dark:text-olive-300">
            {t('nav.myPayslip')} →
          </Link>
        </section>
      </div>

      {!metadataQuery.isLoading && !modelReady && (
        <section role="status" className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 shrink-0" size={18} />
          <div>
            <p className="font-semibold">{meta?.serviceAvailable ? 'ML Model not trained yet' : 'ML Service unreachable'}</p>
            <p className="mt-1 text-xs opacity-90">{meta?.message}</p>
          </div>
        </section>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="surface-card p-6">
          <div className="flex items-center justify-between">
            <Heading title={t('dash.empShapTitle')} subtitle={t('dash.empShapSub')} />
            <BarChart3 className="text-olive-600 dark:text-olive-400" />
          </div>
          {topContributions.length > 0 ? (
            <div className="mt-6 space-y-4">
              {topContributions.map((item) => {
                const positive = item.impact >= 0;
                const width = Math.max(6, Math.round((Math.abs(item.impact) / maxAbsImpact) * 100));
                return (
                  <div key={item.field}>
                    <div className="mb-1.5 flex justify-between text-sm">
                      <span className="font-medium text-olive-800 dark:text-olive-100">{item.feature}<Tip>{item.explanation}</Tip></span>
                      <strong className={`tabular-nums ${positive ? 'text-olive-700 dark:text-olive-300' : 'text-rose-600 dark:text-rose-400'}`}>
                        {positive ? '+' : ''}{item.percentImpact.toFixed(1)}%
                      </strong>
                    </div>
                    <div className="h-2 rounded-full bg-olive-100 dark:bg-olive-800">
                      <div className={`h-2 rounded-full ${positive ? 'bg-olive-700 dark:bg-olive-400' : 'bg-rose-500'}`} style={{ width: `${width}%` }} />
                    </div>
                  </div>
                );
              })}
              <p className="mt-4 text-xs text-olive-400">
                {locale === 'en' ? 'Method:' : 'Phương pháp:'} <b className="text-olive-700 dark:text-olive-200">{aiPrediction.data?.explanationMethod}</b>
              </p>
            </div>
          ) : (
            <div className="mt-6 rounded-xl border border-dashed border-olive-200 bg-olive-50/70 p-6 text-sm text-olive-500 dark:border-olive-700 dark:bg-olive-950/40 dark:text-olive-400">
              {modelReady
                ? (locale === 'en' ? 'Run a prediction on the right to inspect real SHAP feature attributions.' : 'Chạy dự báo ở bảng bên phải để xem phân tích SHAP thực tế cho hồ sơ 19 đặc trưng của bạn.')
                : (locale === 'en' ? 'SHAP breakdown appears once the ML model is loaded.' : 'Biểu đồ SHAP thực tế sẽ hiển thị ngay sau khi mô hình được nạp.')}
            </div>
          )}
        </section>

        <section className="surface-card p-6">
          <div className="flex items-center justify-between">
            <Heading
              title={t('dash.empPredictTitle')}
              subtitle={modelReady ? `${meta?.modelType} · ${new Intl.NumberFormat('vi-VN').format(meta?.usdToVndRate ?? 26000)} ₫/USD × VN ${meta?.marketFactor ?? 0.2}` : 'Waiting for ML model.'}
            />
            <SlidersHorizontal className="text-olive-600 dark:text-olive-400" />
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="font-medium text-olive-700 dark:text-olive-200">{t('dash.empDeptFilter')}</span>
              <select disabled={!modelReady} value={selectedDepartment} onChange={(e) => handleDepartmentChange(e.target.value)} className="mt-1.5 block w-full rounded-xl border px-3 py-2 text-sm disabled:opacity-60">
                {FIXED_DEPARTMENTS.map((dept) => <option key={dept} value={dept}>{dept}</option>)}
              </select>
            </label>
            <label className="block text-sm">
              <span className="font-medium text-olive-700 dark:text-olive-200">{t('dash.empJobTitle')}</span>
              <select disabled={!modelReady} value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} className="mt-1.5 block w-full rounded-xl border px-3 py-2 text-sm disabled:opacity-60">
                {departmentJobTitles.map((title) => <option key={title} value={title}>{title}</option>)}
              </select>
              {derivedFamily && (
                <span className="mt-1 block text-xs text-olive-400">
                  Family: <b className="text-olive-700 dark:text-olive-200">{derivedFamily}</b> · Seniority: <b className="text-olive-700 dark:text-olive-200">{derivedSeniority ?? '—'}</b>
                </span>
              )}
            </label>
            <label className="block text-sm">
              <span className="font-medium text-olive-700 dark:text-olive-200">{t('dash.empEducation')}</span>
              <select disabled={!modelReady} value={form.educationLevel} onChange={(e) => setForm({ ...form, educationLevel: e.target.value })} className="mt-1.5 block w-full rounded-xl border px-3 py-2 text-sm disabled:opacity-60">
                {(meta?.categories['Education Level'] ?? ['High School', "Bachelor's", "Master's", 'PhD']).map((edu) => <option key={edu} value={edu}>{edu}</option>)}
              </select>
            </label>
            <label className="block text-sm">
              <span className="font-medium text-olive-700 dark:text-olive-200">{t('dash.empGender')}</span>
              <select disabled={!modelReady} value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} className="mt-1.5 block w-full rounded-xl border px-3 py-2 text-sm disabled:opacity-60">
                {(meta?.categories['Gender'] ?? ['Male', 'Female']).map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </label>
            <label className="block text-sm sm:col-span-2">
              <span className="font-medium text-olive-700 dark:text-olive-200">
                {t('dash.empAge')} <b className="float-right tabular-nums text-olive-700 dark:text-olive-300">{Math.round(form.age)}</b>
              </span>
              <input disabled={!modelReady} type="range" min="18" max="65" step="1" value={Math.round(form.age)} onChange={(e) => updateNumeric('age', +e.target.value)} className="mt-3 w-full accent-moss-600 dark:accent-moss-400" />
            </label>
            <label className="block text-sm sm:col-span-2">
              <span className="font-medium text-olive-700 dark:text-olive-200">
                {t('dash.empExperience')}{' '}
                <b className="float-right tabular-nums text-olive-700 dark:text-olive-300">
                  {form.yearsOfExperience} {locale === 'en' ? `yrs (Start age: ${derivedStartAge})` : `năm (Bắt đầu: ${derivedStartAge} tuổi · ≥18)`}
                </b>
              </span>
              <input disabled={!modelReady} type="range" min="0" max={maxYearsExp} step="0.5" value={Math.min(form.yearsOfExperience, maxYearsExp)} onChange={(e) => updateNumeric('yearsOfExperience', +e.target.value)} className="mt-2 w-full accent-moss-600 dark:accent-moss-400" />
            </label>
          </div>

          <details className="mt-4 rounded-xl border border-olive-200 p-3.5 text-sm dark:border-olive-700">
            <summary className="cursor-pointer font-semibold text-olive-700 dark:text-olive-200">{t('dash.empAdvancedToggle')}</summary>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="block text-xs"><span>Giờ làm / tuần ({form.simAvgHoursPerWeek}h)</span><input disabled={!modelReady} type="number" min="0" max="168" value={form.simAvgHoursPerWeek} onChange={(e) => updateNumeric('simAvgHoursPerWeek', +e.target.value)} className="mt-1 w-full rounded-lg border px-2.5 py-1.5" /></label>
              <label className="block text-xs"><span>Số dự án hoàn thành</span><input disabled={!modelReady} type="number" min="0" max="500" value={form.simProjectsCompleted} onChange={(e) => updateNumeric('simProjectsCompleted', +e.target.value)} className="mt-1 w-full rounded-lg border px-2.5 py-1.5" /></label>
              <label className="block text-xs"><span>Thâm niên tại công ty (≤ {form.yearsOfExperience})</span><input disabled={!modelReady} type="number" min="0" max={form.yearsOfExperience} step="0.5" value={form.simYearsAtCompany} onChange={(e) => updateNumeric('simYearsAtCompany', Math.min(+e.target.value, form.yearsOfExperience))} className="mt-1 w-full rounded-lg border px-2.5 py-1.5" /></label>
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
            className="btn-olive mt-4 w-full"
          >
            <Sparkles size={15} />
            {aiPrediction.isPending ? t('dash.empRunningPredict') : t('dash.empRunPredict')}
          </button>

          {aiPrediction.isError && <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">{errorDetail || 'ML Service error.'}</p>}

          {aiPrediction.data && (
            <div aria-live="polite" className="mt-5 rounded-2xl border border-olive-200 bg-olive-50/80 p-5 dark:border-olive-700 dark:bg-olive-950/70">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-olive-500 dark:text-olive-400">
                  {locale === 'en' ? 'AI Salary Estimate' : 'Ước tính lương AI'}
                </span>
                <span className="rounded-full bg-olive-200/80 px-2.5 py-0.5 text-[11px] font-semibold text-olive-800 dark:bg-olive-800 dark:text-olive-200">
                  {aiPrediction.data.modelVersion.replace(/^ml_branch_/, '')}
                </span>
              </div>

              <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-olive-950 dark:text-olive-50 sm:text-3xl">
                {fmtPredicted(aiPrediction.data.medianSalary, aiPrediction.data.currency, aiPrediction.data.salaryPeriod, locale)}
              </p>

              <div className="mt-4 grid gap-3 border-t border-olive-200/80 pt-3.5 text-xs dark:border-olive-800 sm:grid-cols-2">
                <div>
                  <span className="block text-olive-500 dark:text-olive-400">
                    {locale === 'en' ? 'Reference Range' : 'Khoảng tham chiếu'}
                  </span>
                  <b className="mt-0.5 block font-semibold tabular-nums text-olive-900 dark:text-olive-100">
                    {fmt(aiPrediction.data.minSalary)} – {fmt(aiPrediction.data.maxSalary)}
                  </b>
                </div>
                {aiPrediction.data.annualMedianVnd > 0 && (
                  <div>
                    <span className="block text-olive-500 dark:text-olive-400">
                      {locale === 'en' ? 'Annualized Estimate' : 'Quy đổi theo năm'}
                    </span>
                    <b className="mt-0.5 block font-semibold tabular-nums text-olive-900 dark:text-olive-100">
                      {fmt(aiPrediction.data.annualMedianVnd)} {t('common.yearSuffix')}
                    </b>
                  </div>
                )}
              </div>

              <p className="mt-3 text-[11px] leading-relaxed text-olive-500 dark:text-olive-400">
                {locale === 'en'
                  ? 'Benchmark estimate for reference only; final compensation requires formal approval.'
                  : 'Mức tham chiếu từ mô hình ML theo mặt bằng thị trường VN; chỉ mang tính tham khảo và cần phê duyệt.'}
              </p>
            </div>
          )}
        </section>
      </div>

      <section className="surface-card p-6">
        <div className="flex items-center justify-between">
          <Heading
            title={locale === 'en' ? 'Suggested Growth Path' : 'Lộ trình phát triển gợi ý'}
            subtitle={locale === 'en' ? 'Priority competencies to elevate impact and compensation band.' : 'Ưu tiên học tập để phát triển kỹ năng và cơ hội nghề nghiệp.'}
          />
          <GraduationCap className="text-olive-600 dark:text-olive-400" />
        </div>
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          {[
            ['Chứng chỉ PMP / Delivery', 'Quản lý dự án · 8 tuần', locale === 'en' ? 'Expected impact: High' : 'Tác động dự kiến: cao'],
            ['Cloud Architecture', 'Thiết kế hệ thống · 6 tuần', locale === 'en' ? 'Expected impact: High' : 'Tác động dự kiến: cao'],
            ['Technical Mentoring', 'Năng lực dẫn dắt · 4 tuần', locale === 'en' ? 'Expected impact: Medium' : 'Tác động dự kiến: vừa'],
          ].map(([title, detail, impact]) => (
            <article key={title} className="rounded-xl border border-olive-200/80 p-4 transition hover:border-olive-400 dark:border-olive-700">
              <h3 className="font-bold text-olive-950 dark:text-olive-50">{title}</h3>
              <p className="mt-1 text-xs text-olive-500 dark:text-olive-400">{detail}</p>
              <p className="mt-3 text-xs font-semibold text-olive-700 dark:text-olive-300">{impact}</p>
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
  const { t, locale } = useTranslation();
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
        locale === 'en'
          ? `AI predictions completed for ${res.predictedCount}/${res.totalTeamMembers} members in ${res.insights.department}.`
          : `Đã chạy dự đoán AI cho ${res.predictedCount}/${res.totalTeamMembers} thành viên phòng ${res.insights.department}.`,
      );
    },
    onError: (err) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setMessage('');
      setErrorMessage(detail || 'Unable to run team AI predictions.');
    },
  });

  const runSingleAiMutation = useMutation({
    mutationFn: predictEmployeeSalary,
    onMutate: (employeeId) => setPredictingEmployeeId(employeeId),
    onSuccess: async (res) => {
      setAiDetail(res);
      setErrorMessage('');
      setMessage(locale === 'en' ? `Updated AI prediction for ${res.employeeName}.` : `Đã cập nhật dự đoán AI cho ${res.employeeName}.`);
      await queryClient.invalidateQueries({ queryKey: ['ai-salary', 'team-insights'] });
    },
    onError: (err) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setMessage('');
      setErrorMessage(detail || 'Unable to predict salary.');
    },
    onSettled: () => setPredictingEmployeeId(null),
  });

  const submitProposal = useMutation({
    mutationFn: createPayrollProposal,
    onSuccess: async () => {
      setProposalTarget(null);
      setProposalReason('');
      setErrorMessage('');
      setMessage(locale === 'en' ? 'Compensation proposal submitted to HR.' : 'Đã gửi đề xuất điều chỉnh lương sang HR.');
      await queryClient.invalidateQueries({ queryKey: ['ai-salary', 'team-insights'] });
      await queryClient.invalidateQueries({ queryKey: ['payroll', 'proposals'] });
    },
    onError: (err) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setMessage('');
      setErrorMessage(detail || 'Unable to submit proposal.');
    },
  });

  const submitAssessment = useMutation({
    mutationFn: ({ id, kpiScore, softSkillScore, notes }: { id: string; kpiScore: number; softSkillScore: number; notes: string }) =>
      recordEmployeeAssessment(id, { kpiScore, softSkillScore, notes: notes || undefined }),
    onSuccess: async () => {
      setAssessTarget(null);
      setAssessNotes('');
      setErrorMessage('');
      setMessage(locale === 'en' ? 'KPI assessment saved.' : 'Đã lưu kết quả đánh giá KPI.');
      await queryClient.invalidateQueries({ queryKey: ['ai-salary', 'team-insights'] });
    },
    onError: (err) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setMessage('');
      setErrorMessage(detail || 'Unable to save assessment.');
    },
  });

  const insights = teamQuery.data;
  const members = insights?.members ?? [];
  const membersPager = usePagination(members, 10);

  if (!isManager) {
    return (
      <section className="surface-card p-8 sm:p-12">
        <p className="text-xs font-bold uppercase tracking-widest text-olive-600 dark:text-olive-400">Manager dashboard</p>
        <h2 className="mt-3 text-3xl font-bold text-olive-950 dark:text-olive-50">{locale === 'en' ? 'Department & Pay Equity' : 'Quản lý phòng ban & công bằng thu nhập'}</h2>
        <button type="button" onClick={onRequireLogin} className="btn-olive mt-6">{t('login.submitBtn')}</button>
      </section>
    );
  }
  if (teamQuery.isLoading) return <p role="status" className="surface-card p-6 text-sm text-olive-500">{t('common.loading')}</p>;
  if (teamQuery.isError || !insights) return <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">Unable to load department team data.</p>;

  const levelRows = level === 'Tất cả' ? members : members.filter((m) => m.level === level);
  const totalPendingRequests = insights.pendingLeaveCount + insights.pendingOvertimeCount;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-olive-600 dark:text-olive-400">
            {t('dash.mgrDeptLabel', { dept: insights.department })}
          </p>
          <Heading
            title={t('dash.mgrTitle', { dept: insights.department })}
            subtitle={`${locale === 'en' ? 'Department Lead' : 'Trưởng phòng phụ trách'}: ${insights.managerName}`}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!members.length || runTeamAiMutation.isPending} onClick={() => runTeamAiMutation.mutate()} className="btn-olive">
            <Sparkles size={15} />
            {runTeamAiMutation.isPending ? t('dash.mgrRunningTeamAi') : t('dash.mgrRunTeamAi')}
          </button>
          <Link to="/leave" className="btn-olive-dark">{t('dash.mgrApproveLeaveBtn', { count: totalPendingRequests })}</Link>
          <Link to="/timekeeping" className="btn-outline-olive">{t('dash.mgrTimekeepingBtn')}</Link>
        </div>
      </div>

      {/* Bento Statistic row with Olive SemiGauge */}
      <div className="grid gap-4 lg:grid-cols-12">
        <section className="surface-card flex flex-wrap items-center justify-around gap-6 p-5 lg:col-span-5">
          <SemiGauge value={insights.averageKpi} max={100} label={insights.averageKpi.toFixed(1)} sublabel={locale === 'en' ? 'Avg Team KPI' : 'KPI TB Nhóm'} />
          <div className="space-y-2 text-xs">
            <p className="text-olive-500 dark:text-olive-400">{locale === 'en' ? 'Team Headcount' : 'Nhân sự'}: <b className="text-olive-950 dark:text-olive-50">{insights.teamSize}</b></p>
            <p className="text-olive-500 dark:text-olive-400">Underpaid: <b className="text-rose-600 dark:text-rose-400">{insights.underpaidCount}</b></p>
            <p className="text-olive-500 dark:text-olive-400">{t('status.inRange')}: <b className="text-olive-800 dark:text-olive-200">{insights.inRangeCount}</b></p>
            <p className="text-olive-500 dark:text-olive-400">Overpaid: <b className="text-amber-700 dark:text-amber-400">{insights.overpaidCount}</b></p>
          </div>
        </section>
        <div className="grid gap-4 sm:grid-cols-3 lg:col-span-7">
          <Metric title={locale === 'en' ? 'Pending Leave' : 'Nghỉ chờ duyệt'} value={String(insights.pendingLeaveCount)} caption={insights.department} />
          <Metric title={locale === 'en' ? 'Pending OT' : 'OT chờ duyệt'} value={String(insights.pendingOvertimeCount)} caption={insights.department} />
          <Metric title={locale === 'en' ? 'HR Proposals' : 'Đề xuất chờ HR'} value={String(insights.pendingProposalsCount)} caption={locale === 'en' ? 'In review' : 'Đang chờ duyệt'} />
        </div>
      </div>

      {message && (
        <div role="status" className="flex justify-between rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
          <span>{message}</span>
          <button onClick={() => setMessage('')} aria-label={t('common.close')}><X size={16} /></button>
        </div>
      )}
      {errorMessage && (
        <div role="alert" className="flex justify-between rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
          <span>{errorMessage}</span>
          <button onClick={() => setErrorMessage('')} aria-label={t('common.close')}><X size={16} /></button>
        </div>
      )}

      <section className="surface-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-olive-100 p-5 dark:border-olive-800">
          <Heading
            title={`${insights.department} (${members.length})`}
            subtitle={locale === 'en' ? 'Run AI salary estimates for the whole department or individual members.' : 'Chạy dự đoán AI cho cả phòng ban hoặc từng nhân viên; gửi đề xuất lương trực tiếp lên HR.'}
          />
          <Users className="shrink-0 text-olive-600 dark:text-olive-400" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="table-head-olive">
              <tr>
                {[
                  t('common.employee'),
                  'KPI Trend',
                  'KPI / Soft Skill',
                  locale === 'en' ? 'Current Salary' : 'Lương hiện tại',
                  locale === 'en' ? 'AI Benchmark' : 'Gợi ý AI',
                  locale === 'en' ? 'Band' : 'Phân loại',
                  t('common.actions'),
                ].map((x) => (
                  <th key={x} className="p-4">{x}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-olive-100 dark:divide-olive-800">
              {membersPager.items.map((m) => (
                <tr key={m.employeeId} className="transition-colors hover:bg-olive-50/70 dark:hover:bg-olive-800/40">
                  <td className="p-4">
                    <b className="text-olive-950 dark:text-olive-50">{m.employeeName}</b>
                    <small className="block text-olive-500 dark:text-olive-400">{m.title} · <span className="font-semibold text-olive-700 dark:text-olive-300">{m.level}</span></small>
                  </td>
                  <td className="p-4">
                    <svg viewBox="0 0 84 24" className="h-7 w-20" aria-label={`KPI ${m.employeeName}`}>
                      <path d={buildSparklinePath(m.kpiHistory)} fill="none" className="stroke-olive-600 dark:stroke-olive-400" strokeWidth="2.5" strokeLinecap="round" />
                    </svg>
                  </td>
                  <td className="p-4 tabular-nums">
                    <b className="text-olive-950 dark:text-olive-50">{m.kpiScore}</b>
                    <small className="block text-xs text-olive-400">{m.softSkillScore ?? '—'} / 5</small>
                  </td>
                  <td className="p-4 font-medium tabular-nums">{fmt(m.currentSalary)}</td>
                  <td className="p-4 tabular-nums">
                    {m.predictedMedian != null ? (
                      <>
                        <b className="text-olive-800 dark:text-olive-200">{fmt(m.predictedMedian)}</b>
                        <small className={`block text-xs ${(m.changePercent ?? 0) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {(m.changePercent ?? 0) >= 0 ? '+' : ''}{(m.changePercent ?? 0).toFixed(1)}%
                        </small>
                      </>
                    ) : (
                      <span className="text-xs text-olive-400">{t('status.noAi')}</span>
                    )}
                  </td>
                  <td className="p-4">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                      m.flag === 'Underpaid'
                        ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                        : m.flag === 'Overpaid'
                          ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                          : m.flag === 'Trong dải'
                            ? 'bg-olive-100 text-olive-800 dark:bg-olive-800 dark:text-olive-200'
                            : 'bg-olive-100 text-olive-500 dark:bg-olive-800 dark:text-olive-400'
                    }`}>
                      {m.flag}
                    </span>
                  </td>
                  <td className="space-x-2 whitespace-nowrap p-4">
                    <button
                      type="button"
                      disabled={predictingEmployeeId === m.employeeId}
                      onClick={() => runSingleAiMutation.mutate(m.employeeId)}
                      className="rounded-lg border border-moss-600/35 bg-moss-50 px-3 py-1.5 text-xs font-semibold text-moss-800 transition hover:border-moss-600 hover:bg-moss-100 disabled:opacity-40 dark:border-moss-500/40 dark:bg-moss-950/70 dark:text-moss-200 dark:hover:bg-moss-900"
                    >
                      {predictingEmployeeId === m.employeeId ? '…' : t('dash.mgrPredictOne')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProposalTarget(m);
                        const suggested = m.changePercent != null && m.changePercent > 0 ? Math.min(25, Math.max(3, Math.round(m.changePercent))) : 8;
                        setProposalPct(String(suggested));
                        setProposalReason('');
                      }}
                      className="rounded-lg bg-ochre-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-ochre-700 dark:bg-ochre-400 dark:text-olive-950 dark:hover:bg-ochre-300"
                    >
                      {m.hasPendingProposal ? t('dash.mgrProposeMore') : t('dash.mgrProposeSalary')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAssessTarget(m);
                        setAssessKpi(String(m.kpiScore));
                        setAssessSoft(String(m.softSkillScore ?? 4));
                        setAssessNotes('');
                      }}
                      className="btn-outline-olive py-1.5 text-xs"
                    >
                      {t('dash.mgrAssessKpi')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!members.length && <p className="p-8 text-center text-sm text-olive-400">No members in {insights.department}.</p>}
        <Pagination
          currentPage={membersPager.page}
          totalPages={membersPager.totalPages}
          totalItems={membersPager.totalItems}
          pageSize={membersPager.pageSize}
          startItem={membersPager.startItem}
          endItem={membersPager.endItem}
          onPageChange={membersPager.setPage}
          onPageSizeChange={membersPager.setPageSize}
          itemLabel={t('pagination.employees')}
        />
      </section>

      <section className="surface-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Heading
            title={locale === 'en' ? 'Peer Comparison by Level' : 'So sánh cùng cấp bậc trong phòng ban'}
            subtitle={locale === 'en' ? 'Compare real salaries & KPI across 5 career levels.' : 'Đối chiếu dữ liệu lương & hiệu suất thật theo 5 cấp bậc.'}
          />
          <select value={level} onChange={(e) => setLevel(e.target.value)} className="rounded-xl border px-3 py-2 text-sm font-medium">
            {MANAGER_LEVEL_FILTERS.map((lvl) => <option key={lvl} value={lvl}>{lvl === 'Tất cả' ? t('common.all') : lvl}</option>)}
          </select>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {levelRows.map((p) => (
            <div key={p.employeeId} className="rounded-xl border border-olive-200/80 p-4 transition hover:border-olive-400 dark:border-olive-700">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <b className="block truncate text-olive-950 dark:text-olive-50">{p.employeeName}</b>
                  <p className="mt-0.5 text-xs text-olive-500 dark:text-olive-400">{p.title} · {p.level}</p>
                </div>
                <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-olive-100 px-3 py-1 text-xs font-semibold tabular-nums text-olive-800 dark:bg-olive-800 dark:text-olive-200">
                  KPI {p.kpiScore}
                </span>
              </div>
              <div className="mt-3 flex justify-between text-xs text-olive-500 dark:text-olive-400">
                <span>{locale === 'en' ? 'Current' : 'Lương hiện tại'}</span>
                <b className="tabular-nums text-olive-900 dark:text-olive-100">{fmt(p.currentSalary)}</b>
              </div>
              <div className="mt-1.5 flex justify-between text-xs text-olive-500 dark:text-olive-400">
                <span>{locale === 'en' ? 'AI Benchmark' : 'Gợi ý AI'}</span>
                <b className="tabular-nums text-olive-700 dark:text-olive-300">{p.predictedMedian != null ? fmt(p.predictedMedian) : '—'}</b>
              </div>
            </div>
          ))}
        </div>
      </section>

      {proposalTarget && (
        <ModalPortal onClose={() => setProposalTarget(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitProposal.mutate({ employeeId: proposalTarget.employeeId, proposedChangePercent: Number(proposalPct), reason: proposalReason });
            }}
            className="surface-card w-full max-w-md space-y-4 p-6 shadow-2xl"
          >
            <h3 className="text-lg font-bold text-olive-950 dark:text-olive-50">{t('dash.mgrProposeSalary')} · {proposalTarget.employeeName}</h3>
            <p className="text-xs text-olive-500 tabular-nums dark:text-olive-400">
              {fmt(proposalTarget.currentSalary)}{proposalTarget.predictedMedian != null ? ` · AI: ${fmt(proposalTarget.predictedMedian)}` : ''}
            </p>
            <label className="block text-sm font-medium">{locale === 'en' ? 'Proposed change (%)' : 'Mức đề xuất thay đổi (%)'}
              <input required type="number" min={-50} max={100} step="0.5" value={proposalPct} onChange={(e) => setProposalPct(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2" />
            </label>
            <label className="block text-sm font-medium">{t('common.reason')}
              <textarea required minLength={4} rows={3} value={proposalReason} onChange={(e) => setProposalReason(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setProposalTarget(null)} className="btn-outline-olive">{t('common.cancel')}</button>
              <button disabled={submitProposal.isPending} className="btn-olive">{submitProposal.isPending ? t('common.saving') : t('dash.mgrProposeSalary')}</button>
            </div>
          </form>
        </ModalPortal>
      )}

      {assessTarget && (
        <ModalPortal onClose={() => setAssessTarget(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitAssessment.mutate({ id: assessTarget.employeeId, kpiScore: Number(assessKpi), softSkillScore: Number(assessSoft), notes: assessNotes });
            }}
            className="surface-card w-full max-w-md space-y-4 p-6 shadow-2xl"
          >
            <h3 className="text-lg font-bold text-olive-950 dark:text-olive-50">{t('dash.mgrAssessKpi')} · {assessTarget.employeeName}</h3>
            <label className="block text-sm font-medium">KPI (0 – 150)
              <input required type="number" min={0} max={150} step="0.5" value={assessKpi} onChange={(e) => setAssessKpi(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2" />
            </label>
            <label className="block text-sm font-medium">{locale === 'en' ? 'Soft skill score (0 – 5)' : 'Điểm năng lực (0 – 5)'}
              <input required type="number" min={0} max={5} step="0.1" value={assessSoft} onChange={(e) => setAssessSoft(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2" />
            </label>
            <label className="block text-sm font-medium">{locale === 'en' ? 'Review notes' : 'Nhận xét kỳ đánh giá'}
              <textarea rows={3} value={assessNotes} onChange={(e) => setAssessNotes(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAssessTarget(null)} className="btn-outline-olive">{t('common.cancel')}</button>
              <button disabled={submitAssessment.isPending} className="btn-olive">{submitAssessment.isPending ? t('common.saving') : t('common.save')}</button>
            </div>
          </form>
        </ModalPortal>
      )}

      {aiDetail && (
        <ModalPortal onClose={() => setAiDetail(null)}>
          <section role="dialog" aria-modal="true" className="surface-card max-h-[90vh] w-full max-w-lg overflow-y-auto p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-olive-100 pb-3 dark:border-olive-800">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-olive-500">AI Prediction · {aiDetail.prediction.modelVersion}</p>
                <h3 className="mt-1 text-lg font-bold text-olive-950 dark:text-olive-50">{aiDetail.employeeName}</h3>
                <p className="text-xs text-olive-500 dark:text-olive-400">{aiDetail.title} · {aiDetail.department}</p>
              </div>
              <button type="button" onClick={() => setAiDetail(null)} aria-label={t('common.close')} className="rounded-lg p-1.5 text-olive-400 hover:bg-olive-100 dark:hover:bg-olive-800"><X size={18} /></button>
            </div>

            <div className="olive-spotlight mt-4 grid grid-cols-2 gap-3 p-4 text-sm">
              <div>
                <span className="text-xs text-olive-300">{locale === 'en' ? 'Current Salary' : 'Lương hiện tại'}</span>
                <p className="mt-0.5 font-bold tabular-nums text-white">{fmt(aiDetail.currentSalary)}</p>
              </div>
              <div>
                <span className="text-xs text-olive-200">{locale === 'en' ? 'AI Median' : 'AI gợi ý (trung vị)'}</span>
                <p className="mt-0.5 font-bold tabular-nums text-white">{fmt(aiDetail.prediction.medianSalary)}</p>
              </div>
              <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-2.5 text-xs text-olive-200">
                <span className="tabular-nums">{fmt(aiDetail.prediction.minSalary)} – {fmt(aiDetail.prediction.maxSalary)}</span>
                <span className="rounded-full bg-white/15 px-2.5 py-0.5 font-semibold text-white">{aiDetail.flag}</span>
              </div>
            </div>

            {aiDetail.prediction.contributions.length > 0 && (
              <div className="mt-4 space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-olive-400">{aiDetail.prediction.explanationMethod}</p>
                {aiDetail.prediction.contributions.slice(0, 6).map((item) => {
                  const positive = item.impact >= 0;
                  const maxImp = Math.max(...aiDetail.prediction.contributions.slice(0, 6).map((c) => Math.abs(c.impact)), 0.0001);
                  const pctWidth = Math.max(8, Math.round((Math.abs(item.impact) / maxImp) * 100));
                  return (
                    <div key={item.field}>
                      <div className="mb-1 flex justify-between text-xs">
                        <span className="font-medium text-olive-700 dark:text-olive-200">{item.feature}</span>
                        <strong className={`tabular-nums ${positive ? 'text-olive-700 dark:text-olive-300' : 'text-rose-600 dark:text-rose-400'}`}>
                          {positive ? '+' : ''}{item.percentImpact.toFixed(1)}%
                        </strong>
                      </div>
                      <div className="h-1.5 rounded-full bg-olive-100 dark:bg-olive-800">
                        <div className={`h-1.5 rounded-full ${positive ? 'bg-olive-700 dark:bg-olive-400' : 'bg-rose-500'}`} style={{ width: `${pctWidth}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <p className="mt-4 text-xs text-olive-400">{aiDetail.prediction.disclaimer}</p>
            <div className="mt-5 flex justify-end">
              <button type="button" onClick={() => setAiDetail(null)} className="btn-outline-olive">{t('common.close')}</button>
            </div>
          </section>
        </ModalPortal>
      )}
    </div>
  );
}

function HrAdmin({ isHr, onRequireLogin }: { isHr: boolean; onRequireLogin: () => void }) {
  const { t, locale } = useTranslation();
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
      setMessage(data.modelLoaded ? `Reloaded ML model (${data.modelType}).` : (data.message ?? 'Model not found.'));
    },
    onError: () => { setMessage(''); setErrorMessage('Unable to reload ML model.'); },
  });

  const runBatchMutation = useMutation({
    mutationFn: runCompanyPredictions,
    onSuccess: (res) => {
      queryClient.setQueryData(['ai-salary', 'hr-insights'], res.insights);
      setErrorMessage('');
      setMessage(
        locale === 'en'
          ? `AI predictions completed for ${res.predictedCount} active employees.`
          : `Đã hoàn tất dự đoán AI cho ${res.predictedCount} nhân viên đang làm việc.`,
      );
    },
    onError: (err) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setMessage('');
      setErrorMessage(detail || 'Unable to run company AI predictions.');
    },
  });

  const decisionMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approved' | 'rejected' }) => decidePayrollProposal(id, decision),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['payroll', 'proposals'] }),
    onError: () => { setMessage(''); setErrorMessage('Unable to update proposal.'); },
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
          <p className="text-xs font-bold uppercase tracking-widest text-olive-600 dark:text-olive-400">AI HR · Compensation Intelligence</p>
          <Heading title={t('dash.hrTitle')} subtitle={t('dash.hrSub')} />
        </div>
        {authenticated && (
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!mlMeta?.modelLoaded || runBatchMutation.isPending} onClick={() => runBatchMutation.mutate()} className="btn-olive">
              <Play size={15} />
              {runBatchMutation.isPending ? t('dash.hrRunningCompanyAi') : t('dash.hrRunCompanyAi')}
            </button>
            <button type="button" disabled={!insights?.topChanges.length} onClick={() => handleExport(exportEmployeePredictionsCsv, 'Export failed')} className="btn-outline-olive">
              <Download size={15} /> {t('dash.hrExportEmpCsv')}
            </button>
            <button type="button" disabled={!insights?.topChanges.length} onClick={() => handleExport(exportPredictionsMLCsv, 'Export failed')} className="btn-olive-dark">
              <Download size={15} /> {t('dash.hrExportMlCsv')}
            </button>
          </div>
        )}
      </div>

      {/* Bento Overview with Olive Donut Chart (inspired by Finance Manager reference) */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="grid gap-4 sm:grid-cols-2 lg:col-span-5">
          <Metric
            title={locale === 'en' ? 'Current Base Payroll' : 'Quỹ lương cơ bản'}
            value={authenticated && insights ? fmt(insights.currentMonthlyPayroll) : masked}
            caption={authenticated && insights ? `${insights.totalActiveEmployees} ${t('pagination.employees')}` : 'HR only'}
          />
          <Metric
            title={locale === 'en' ? 'AI Benchmark Payroll' : 'Quỹ lương AI tham chiếu'}
            value={authenticated && insights ? fmt(insights.projectedMonthlyPayroll) : masked}
            caption={authenticated && insights ? `${insights.payrollDelta >= 0 ? '+' : ''}${fmt(insights.payrollDelta)}` : 'HR only'}
          />
          <Metric
            title={locale === 'en' ? 'Model R² Score' : 'Hiệu năng mô hình'}
            value={authenticated && mlMeta?.modelLoaded ? `R² ${mlMeta.metrics.R2?.toFixed(3) ?? '—'}` : 'Offline'}
            caption={authenticated && mlMeta?.modelLoaded ? `${mlMeta.modelType} · ${mlMeta.trainingRows ?? 0} rows` : 'HR only'}
          />
          <Metric
            title={locale === 'en' ? 'Pending Proposals' : 'Đề xuất chờ duyệt'}
            value={authenticated ? String(pendingProposals.length) : '—'}
            caption={locale === 'en' ? 'Awaiting HR' : 'Cần HR phê duyệt'}
          />
        </div>

        <section className="surface-card p-6 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-sm font-bold text-olive-950 dark:text-olive-50">
              {locale === 'en' ? 'Pay Equity Distribution (±10%)' : 'Phân bổ công bằng thu nhập (±10%)'}
            </h3>
            <span className="text-xs text-olive-400">
              {authenticated && insights ? `${insights.predictedEmployees}/${insights.totalActiveEmployees} AI` : '—'}
            </span>
          </div>
          <PayEquityDonut
            underpaid={insights?.underpaidCount ?? 0}
            inRange={insights?.inRangeCount ?? 0}
            overpaid={insights?.overpaidCount ?? 0}
            totalLabel={locale === 'en' ? 'Predicted' : 'Đã dự đoán'}
            centerValue={authenticated && insights ? `${insights.predictedEmployees} NV` : '—'}
            locale={locale}
          />
        </section>
      </div>

      {message && (
        <div role="status" className="flex justify-between rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
          <span>{message}</span>
          <button onClick={() => setMessage('')} aria-label={t('common.close')}><X size={16} /></button>
        </div>
      )}
      {errorMessage && (
        <div role="alert" className="flex justify-between rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
          <span>{errorMessage}</span>
          <button onClick={() => setErrorMessage('')} aria-label={t('common.close')}><X size={16} /></button>
        </div>
      )}

      {/* Top variance table */}
      <section className="surface-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-olive-100 p-5 dark:border-olive-800">
          <div>
            <h3 className="flex items-center gap-2 text-lg font-bold text-olive-950 dark:text-olive-50">
              <TrendingUp size={18} className="text-olive-600 dark:text-olive-400" />
              {locale === 'en' ? 'Largest Predicted Compensation Variances' : 'Nhân viên có biến động lương dự đoán lớn nhất'}
            </h3>
            <p className="mt-1 text-xs text-olive-500 dark:text-olive-400">
              1 USD = {new Intl.NumberFormat('vi-VN').format(mlMeta?.usdToVndRate ?? 26000)} ₫ × VN {mlMeta?.marketFactor ?? 0.2}
            </p>
          </div>
          {authenticated && (
            <div className="flex flex-wrap gap-1 rounded-xl border border-olive-200 bg-olive-50 p-1 text-xs font-semibold dark:border-olive-700 dark:bg-olive-950">
              {(
                [
                  ['all', `${t('common.all')} (${insights?.topChanges.length ?? 0})`],
                  ['Underpaid', `Underpaid (${insights?.underpaidCount ?? 0})`],
                  ['Overpaid', `Overpaid (${insights?.overpaidCount ?? 0})`],
                  ['Trong dải', `${t('status.inRange')} (${insights?.inRangeCount ?? 0})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setVarianceFilter(key)}
                  className={`rounded-lg px-2.5 py-1 transition-colors ${
                    varianceFilter === key
                      ? 'bg-moss-600 text-white shadow-sm dark:bg-moss-400 dark:text-olive-950'
                      : 'text-olive-600 hover:text-moss-700 dark:text-olive-400 dark:hover:text-moss-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        {authenticated ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-sm">
                <thead className="table-head-olive">
                  <tr>
                    <th className="p-4">#</th>
                    <th className="p-4">{t('common.employee')}</th>
                    <th className="p-4">{locale === 'en' ? 'Title / Level' : 'Chức danh / Cấp bậc'}</th>
                    <th className="p-4">{locale === 'en' ? 'Current' : 'Lương hiện tại'}</th>
                    <th className="p-4">{locale === 'en' ? 'AI Median' : 'AI dự đoán'}</th>
                    <th className="p-4">{locale === 'en' ? 'Delta' : 'Mức thay đổi'}</th>
                    <th className="p-4">{locale === 'en' ? 'Band' : 'Phân loại'}</th>
                    <th className="p-4">SHAP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-olive-100 dark:divide-olive-800">
                  {variancePager.items.map((emp, idx) => (
                    <tr key={emp.predictionId} className="transition-colors hover:bg-olive-50/70 dark:hover:bg-olive-800/40">
                      <td className="p-4 font-bold tabular-nums text-olive-400">{(variancePager.page - 1) * variancePager.pageSize + idx + 1}</td>
                      <td className="p-4">
                        <b className="text-olive-950 dark:text-olive-50">{emp.employeeName}</b>
                        <small className="block text-olive-500 dark:text-olive-400">{emp.employeeId} · {emp.department}</small>
                      </td>
                      <td className="p-4">
                        <div>{emp.title}</div>
                        <span className="mt-0.5 inline-block rounded-md bg-olive-100 px-2 py-0.5 text-xs font-semibold text-olive-800 dark:bg-olive-800 dark:text-olive-200">{emp.level}</span>
                      </td>
                      <td className="p-4 tabular-nums">{fmt(emp.currentSalary)}</td>
                      <td className="p-4 tabular-nums">
                        <b className="text-olive-800 dark:text-olive-200">{fmt(emp.predictedMedian)}</b>
                        <small className="block text-xs text-olive-400">{fmt(emp.predictedMin)} – {fmt(emp.predictedMax)}</small>
                      </td>
                      <td className="p-4 tabular-nums">
                        <b className={emp.changePercent >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                          {emp.changePercent >= 0 ? '+' : ''}{emp.changePercent.toFixed(1)}%
                        </b>
                        <small className="block text-xs text-olive-400">{emp.changeAmount >= 0 ? '+' : ''}{fmt(emp.changeAmount)}</small>
                      </td>
                      <td className="p-4">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          emp.flag === 'Underpaid'
                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                            : emp.flag === 'Overpaid'
                              ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                              : 'bg-olive-100 text-olive-800 dark:bg-olive-800 dark:text-olive-200'
                        }`}>
                          {emp.flag}
                        </span>
                      </td>
                      <td className="p-4 text-xs text-olive-500 dark:text-olive-400">
                        {emp.topFactors.length > 0 ? (
                          <ul className="space-y-0.5">
                            {emp.topFactors.map((f) => (
                              <li key={f.field}>
                                {f.feature}: <b className={`tabular-nums ${f.percentImpact >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{f.percentImpact >= 0 ? '+' : ''}{f.percentImpact.toFixed(1)}%</b>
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
            {!filteredChanges.length && <p className="p-8 text-center text-sm text-olive-400">{locale === 'en' ? 'No prediction results for this filter.' : 'Chưa có kết quả dự đoán phù hợp bộ lọc.'}</p>}
            <Pagination
              currentPage={variancePager.page}
              totalPages={variancePager.totalPages}
              totalItems={variancePager.totalItems}
              pageSize={variancePager.pageSize}
              startItem={variancePager.startItem}
              endItem={variancePager.endItem}
              onPageChange={variancePager.setPage}
              onPageSizeChange={variancePager.setPageSize}
              itemLabel={t('pagination.employees')}
            />
          </>
        ) : (
          <p className="p-8 text-center text-sm text-olive-400">HR only.</p>
        )}
      </section>

      {/* Model Weights + ML Operations */}
      <div className="grid gap-6 xl:grid-cols-5">
        <section className="surface-card p-6 xl:col-span-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <Heading
              title={locale === 'en' ? 'Global Model Feature Weights' : 'Báo cáo trọng số quan trọng của mô hình'}
              subtitle={report?.modelLoaded ? `${report.importanceMethod}` : 'Model not loaded.'}
            />
            {authenticated && (
              <button type="button" disabled={!report?.modelLoaded} onClick={() => handleExport(exportModelReportCsv, 'Export failed')} className="btn-outline-olive text-xs">
                <Download size={14} /> CSV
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
                      <span className="font-medium text-olive-800 dark:text-olive-100">
                        <span className="mr-2 inline-block w-5 text-olive-400">#{item.rank}</span>
                        {item.feature} <code className="ml-1 text-[11px] text-olive-400">({item.field})</code>
                      </span>
                      <strong className="tabular-nums text-olive-700 dark:text-olive-300">{item.weightPercent.toFixed(2)}%</strong>
                    </div>
                    <div className="h-2 rounded-full bg-olive-100 dark:bg-olive-800">
                      <div className="h-2 rounded-full bg-olive-700 dark:bg-olive-400" style={{ width: `${width}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="mt-6 rounded-xl bg-olive-50 p-6 text-center text-sm text-olive-400 dark:bg-olive-950">{t('common.loading')}</p>
          )}
        </section>

        <section className="surface-card p-6 xl:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <Heading title="ML Microservice" subtitle={locale === 'en' ? 'Model status, retrain pipeline, and governance.' : 'Trạng thái mô hình, retrain từ bảng lương và nguyên tắc phê duyệt.'} />
            <BrainCircuit className="shrink-0 text-olive-600 dark:text-olive-400" />
          </div>
          {authenticated && (
            <div className="mt-5 space-y-3 rounded-xl border border-olive-200 bg-olive-50 p-4 text-xs dark:border-olive-800 dark:bg-olive-950">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-olive-700 dark:text-olive-200">ML Service</span>
                <span className={`rounded-full px-2.5 py-0.5 font-semibold ${mlMeta?.modelLoaded ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'}`}>
                  {mlMeta?.modelLoaded ? `Ready (${mlMeta.modelType})` : 'Offline'}
                </span>
              </div>
              {mlMeta?.modelLoaded && (
                <div className="space-y-1 text-olive-500 dark:text-olive-400 tabular-nums">
                  <p>Holdout R²: <b className="text-olive-900 dark:text-olive-50">{mlMeta.metrics.R2?.toFixed(4) ?? '—'}</b> · MAE: <b className="text-olive-900 dark:text-olive-50">${mlMeta.metrics.MAE ? Math.round(mlMeta.metrics.MAE).toLocaleString('en-US') : '—'}</b></p>
                  <p>Rows: <b className="text-olive-900 dark:text-olive-50">{mlMeta.trainingRows ?? '—'}</b></p>
                </div>
              )}
              {retrainStatus && (
                <div className="rounded-lg border border-olive-200 bg-white p-3 text-olive-700 dark:border-olive-800 dark:bg-olive-900 dark:text-olive-200">
                  <p className="font-semibold">Retrain: {retrainStatus.running ? 'Running…' : 'Idle'}</p>
                  {retrainStatus.lastError && <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{retrainStatus.lastError}</p>}
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" disabled={reloadMutation.isPending} onClick={() => reloadMutation.mutate()} className="btn-outline-olive py-1.5 text-xs">
                  <RefreshCw size={13} className={reloadMutation.isPending ? 'animate-spin' : ''} /> Reload
                </button>
                <Link to="/payroll" className="btn-olive-dark py-1.5 text-xs">
                  {locale === 'en' ? 'Sync Payroll →' : 'Đồng bộ lương →'}
                </Link>
              </div>
            </div>
          )}
          <div className="mt-4 flex gap-3 rounded-xl border border-olive-200 p-4 dark:border-olive-800">
            <LockKeyhole size={17} className="shrink-0 text-olive-600 dark:text-olive-400" />
            <p className="text-xs leading-relaxed text-olive-500 dark:text-olive-400">
              {locale === 'en'
                ? 'AI provides benchmarks & SHAP weights only. Every salary adjustment requires HR approval.'
                : 'AI chỉ cung cấp mức tham chiếu và trọng số giải thích. Mọi điều chỉnh lương đều phải qua phê duyệt của HR.'}
            </p>
          </div>
        </section>
      </div>

      {/* Payroll adjustment proposals */}
      <section className="surface-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-olive-100 p-5 dark:border-olive-800">
          <div>
            <h3 className="font-bold text-olive-950 dark:text-olive-50">{locale === 'en' ? 'Pending Salary Proposals' : 'Duyệt đề xuất điều chỉnh lương'}</h3>
            <p className="mt-1 text-xs text-olive-500 dark:text-olive-400">{locale === 'en' ? 'No changes are applied automatically.' : 'Không có thay đổi nào được áp dụng tự động.'}</p>
          </div>
          <span className="rounded-full bg-olive-100 px-3 py-1 text-xs font-bold text-olive-800 dark:bg-olive-800 dark:text-olive-200">{authenticated ? pendingProposals.length : '—'}</span>
        </div>
        <div className="divide-y divide-olive-100 dark:divide-olive-800">
          {proposalsPager.items.map((proposal) => (
            <div key={proposal.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div>
                <b className="text-olive-950 dark:text-olive-50">{proposal.employeeName}</b>
                <p className="mt-1 text-xs text-olive-500 dark:text-olive-400">{proposal.department} · {proposal.reason}</p>
              </div>
              <div className="flex items-center gap-3">
                <b className="tabular-nums text-olive-700 dark:text-olive-300">+{proposal.proposedChangePercent.toFixed(1)}%</b>
                <button onClick={() => decisionMutation.mutate({ id: proposal.id, decision: 'rejected' })} className="btn-outline-olive py-1.5 text-xs">{t('common.reject')}</button>
                <button onClick={() => decisionMutation.mutate({ id: proposal.id, decision: 'approved' })} className="btn-olive py-1.5 text-xs"><Check size={14} />{t('common.approve')}</button>
              </div>
            </div>
          ))}
          {!pendingProposals.length && <p className="p-6 text-center text-sm text-olive-400">{locale === 'en' ? 'No pending proposals.' : 'Không còn đề xuất chờ xử lý.'}</p>}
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
          itemLabel={t('pagination.proposals')}
        />
      </section>
    </div>
  );
}

export default function IncomeDashboardPage() {
  const [previewRole, setPreviewRole] = useState<Role>('employee');
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const session = useAuthStore();
  const { t } = useTranslation();
  const authenticated = Boolean(session.isAuthenticated && session.user);
  const activeRole = authenticated && session.user ? (session.user.role as Role) : previewRole;

  const content = activeRole === 'employee'
    ? <Employee />
    : activeRole === 'manager'
      ? <Manager isManager={session.user?.role === 'manager'} onRequireLogin={() => setLoginModalOpen(true)} />
      : <HrAdmin isHr={session.user?.role === 'hr'} onRequireLogin={() => setLoginModalOpen(true)} />;

  return (
    <div className="space-y-6">
      {!authenticated && (
        <header className="surface-card flex flex-wrap items-center justify-between gap-3 p-4">
          <Link to="/" className="flex items-center gap-3">
            <span className="rounded-xl bg-olive-800 p-1.5"><BrandLogo size={26} /></span>
            <span><b className="block text-sm text-olive-950 dark:text-olive-50">{t('brand.name')}</b><small className="text-olive-500">{t('brand.tagline')}</small></span>
          </Link>
          <div className="flex items-center gap-2.5">
            <ThemeLangControls />
            <Link to="/login" className="btn-olive py-2 text-xs">{t('login.submitBtn')}</Link>
          </div>
        </header>
      )}
      {!authenticated && (
        <nav className="surface-card flex w-fit gap-1 p-1.5">
          {([['employee', t('role.employee')], ['manager', t('role.manager')], ['hr', t('role.hr')]] as [Role, string][]).map(([id, label]) => (
            <button key={id} onClick={() => setPreviewRole(id)} className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${previewRole === id ? 'bg-moss-600 text-white shadow-sm dark:bg-moss-400 dark:text-olive-950' : 'text-olive-600 hover:text-moss-700 dark:text-olive-400'}`}>
              {label}
            </button>
          ))}
        </nav>
      )}
      {content}
      {loginModalOpen && <LoginRequiredModal onClose={() => setLoginModalOpen(false)} />}
    </div>
  );
}
