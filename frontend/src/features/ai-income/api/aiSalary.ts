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
  currency: string;
  salaryPeriod: string;
  jobTitles: string[];
  titleToFamily: Record<string, string>;
  titleToSeniority: Record<string, number>;
  categories: Record<string, string[]>;
  fieldLabels: Record<string, string>;
  message: string | null;
}

export async function getAIMetadata(): Promise<AIMetadata> {
  const { data } = await api.get<AIMetadata>('/ai-salary/metadata');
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

export async function simulateBudget(input: { kpiWeight: number; tenureWeight: number; currentBudget: number }) {
  const { data } = await api.post<{ currentBudget: number; projectedBudget: number; changeAmount: number; modelVersion: string; disclaimer: string }>('/ai-salary/budget-simulation', input);
  return data;
}
