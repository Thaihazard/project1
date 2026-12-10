import api from '@/lib/axios';

export interface SalaryPredictionInput {
  age: number;
  gender: string;
  educationLevel: string;
  jobTitle: string;
  yearsOfExperience: number;
  educationOrdinal?: number;
  careerStartAge?: number;
  seniorityLevel?: number;
  jobFamily?: string;
  simAvgHoursPerWeek: number;
  simProjectsCompleted: number;
  simYearsAtCompany: number;
  simNumJobChanges: number;
  simEmploymentType: string;
  simWorkMode: string;
  simAbsenceDaysPerMonth: number;
  simLocationCostLevel: number;
  simCompanySize: string;
  simIndustry: string;
  currentSalary?: number;
  employeeId?: string;
}

export interface FeatureContribution {
  field: string;
  feature: string;
  impact: number;
  percentImpact: number;
  explanation: string;
}

export interface SalaryPrediction {
  minSalary: number;
  medianSalary: number;
  maxSalary: number;
  annualMedianVnd: number;
  rawMedianUsd: number;
  usdToVndRate: number;
  marketFactor: number;
  changePercent: number;
  currency: string;
  salaryPeriod: string;
  modelVersion: string;
  explanationMethod: string;
  contributions: FeatureContribution[];
  resolvedFeatures: Record<string, unknown>;
  disclaimer: string;
}

export interface AIMetadata {
  serviceAvailable: boolean;
  modelLoaded: boolean;
  modelType: string | null;
  metrics: Record<string, number>;
  trainingRows: number | null;
  usdToVndRate: number;
  marketFactor: number;
  trainSalaryPeriod: string;
  currency: string;
  salaryPeriod: string;
  jobTitles: string[];
  titleToFamily: Record<string, string>;
  titleToSeniority: Record<string, number>;
  titlesByDepartment: Record<string, string[]>;
  categories: Record<string, string[]>;
  fieldLabels: Record<string, string>;
  message: string | null;
}

export interface FeatureImportanceItem {
  rank: number;
  field: string;
  feature: string;
  importance: number;
  weightPercent: number;
}

export interface AIModelReport {
  serviceAvailable: boolean;
  modelLoaded: boolean;
  modelType: string | null;
  metrics: Record<string, number>;
  trainingRows: number | null;
  usdToVndRate: number;
  marketFactor: number;
  trainSalaryPeriod: string;
  currency: string;
  salaryPeriod: string;
  importanceMethod: string;
  featureImportances: FeatureImportanceItem[];
  message: string | null;
}

export interface EmployeeVariance {
  predictionId: string;
  employeeId: string;
  employeeName: string;
  department: string;
  title: string;
  level: string;
  currentSalary: number;
  predictedMin: number;
  predictedMedian: number;
  predictedMax: number;
  changeAmount: number;
  changePercent: number;
  flag: string;
  topFactors: FeatureContribution[];
  modelVersion: string;
  predictedAt: string;
}

export interface HRInsights {
  totalActiveEmployees: number;
  predictedEmployees: number;
  currentMonthlyPayroll: number;
  projectedMonthlyPayroll: number;
  payrollDelta: number;
  underpaidCount: number;
  inRangeCount: number;
  overpaidCount: number;
  topChanges: EmployeeVariance[];
  lastRunAt: string | null;
}

export interface CompanyPredictResult {
  predictedCount: number;
  failedCount: number;
  errors: Array<{ employeeId: string; detail: string }>;
  insights: HRInsights;
}

export interface TeamMemberInsight {
  employeeId: string;
  employeeName: string;
  department: string;
  title: string;
  level: string;
  kpiScore: number;
  softSkillScore: number | null;
  yearsExperience: number | null;
  kpiHistory: number[];
  currentSalary: number;
  predictedMin: number | null;
  predictedMedian: number | null;
  predictedMax: number | null;
  changeAmount: number | null;
  changePercent: number | null;
  flag: string;
  hasPendingProposal: boolean;
  topFactors: FeatureContribution[];
}

export interface TeamInsights {
  managerId: string;
  managerName: string;
  department: string;
  teamSize: number;
  averageKpi: number;
  pendingProposalsCount: number;
  pendingLeaveCount: number;
  pendingOvertimeCount: number;
  underpaidCount: number;
  inRangeCount: number;
  overpaidCount: number;
  members: TeamMemberInsight[];
}

export interface TeamPredictResult {
  totalTeamMembers: number;
  predictedCount: number;
  failedCount: number;
  errors: Array<{ employeeId: string; detail: string }>;
  insights: TeamInsights;
}

export interface EmployeeSinglePredictResult {
  employeeId: string;
  employeeName: string;
  department: string;
  title: string;
  currentSalary: number;
  flag: string;
  prediction: SalaryPrediction;
}

export interface RetrainStatus {
  serviceAvailable: boolean;
  running: boolean;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  lastError: string | null;
  lastMetrics: Record<string, number>;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function getAIMetadata(): Promise<AIMetadata> {
  const { data } = await api.get<AIMetadata>('/ai-salary/metadata');
  return data;
}

export async function getAIModelReport(): Promise<AIModelReport> {
  const { data } = await api.get<AIModelReport>('/ai-salary/model-report');
  return data;
}

export async function getRetrainStatus(): Promise<RetrainStatus> {
  const { data } = await api.get<RetrainStatus>('/ai-salary/retrain-status');
  return data;
}

export async function reloadAIModel(): Promise<AIMetadata> {
  const { data } = await api.post<AIMetadata>('/ai-salary/reload');
  return data;
}

export async function predictSalary(input: SalaryPredictionInput): Promise<SalaryPrediction> {
  const { data } = await api.post<SalaryPrediction>('/ai-salary/simulate', input);
  return data;
}

export async function getHRInsights(): Promise<HRInsights> {
  const { data } = await api.get<HRInsights>('/ai-salary/hr-insights');
  return data;
}

export async function getTeamInsights(): Promise<TeamInsights> {
  const { data } = await api.get<TeamInsights>('/ai-salary/team-insights');
  return data;
}

export async function runCompanyPredictions(): Promise<CompanyPredictResult> {
  const { data } = await api.post<CompanyPredictResult>('/ai-salary/predict-company');
  return data;
}

export async function runTeamPredictions(): Promise<TeamPredictResult> {
  const { data } = await api.post<TeamPredictResult>('/ai-salary/predict-team');
  return data;
}

export async function predictEmployeeSalary(employeeId: string): Promise<EmployeeSinglePredictResult> {
  const { data } = await api.post<EmployeeSinglePredictResult>(`/ai-salary/predict-employee/${encodeURIComponent(employeeId)}`);
  return data;
}

export async function exportModelReportCsv(): Promise<void> {
  const { data } = await api.get<Blob>('/ai-salary/model-report/export', { responseType: 'blob' });
  downloadBlob(data, 'ai-model-weights-report.csv');
}

export async function exportEmployeePredictionsCsv(): Promise<void> {
  const { data } = await api.get<Blob>('/ai-salary/predictions/export', { responseType: 'blob' });
  downloadBlob(data, 'employee-ai-predictions.csv');
}

export async function exportPredictionsMLCsv(): Promise<void> {
  const { data } = await api.get<Blob>('/ai-salary/predictions/export-ml-csv', { responseType: 'blob' });
  downloadBlob(data, 'ai-predictions-ml-log.csv');
}
