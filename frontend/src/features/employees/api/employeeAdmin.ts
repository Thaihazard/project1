import api from '@/lib/axios';
export { inferLevelFromExperience } from '../utils/level';

export const FIXED_DEPARTMENTS = ['Engineering', 'Data Platform', 'Product', 'Business Operations'] as const;

export interface DepartmentSummary {
  id: string;
  name: string;
  managerId: string | null;
  managerName: string | null;
  employeeCount: number;
}

export interface ManagedEmployee {
  id: string;
  fullName: string;
  email: string | null;
  title: string;
  department: string;
  level: string;
  role: 'employee' | 'manager';
  isActive: boolean;
  managerId?: string | null;
  baseSalary: number;
  kpiScore: number;
  softSkillScore?: number | null;
  yearsExperience?: number | null;
  certificationCount?: number | null;
  hireDate?: string | null;
  terminationDate?: string | null;
  dependentsCount: number;
  age?: number | null;
  gender?: string | null;
  educationLevel?: string | null;
  jobFamily?: string | null;
  seniorityLevel?: number | null;
  simAvgHoursPerWeek?: number | null;
  simProjectsCompleted?: number | null;
  simYearsAtCompany?: number | null;
  simNumJobChanges?: number | null;
  simEmploymentType?: string | null;
  simWorkMode?: string | null;
  simAbsenceDaysPerMonth?: number | null;
  simLocationCostLevel?: number | null;
  simCompanySize?: string | null;
  simIndustry?: string | null;
}

export interface NewEmployee {
  fullName: string;
  email: string;
  title: string;
  department: string;
  level?: string | null;
  role: 'employee' | 'manager';
  baseSalary: number;
  kpiScore: number;
  softSkillScore: number;
  yearsExperience?: number | null;
  certificationCount?: number | null;
  hireDate?: string | null;
  dependentsCount: number;
  age?: number | null;
  gender?: string | null;
  educationLevel?: string | null;
  jobFamily?: string | null;
  seniorityLevel?: number | null;
  simAvgHoursPerWeek?: number | null;
  simProjectsCompleted?: number | null;
  simYearsAtCompany?: number | null;
  simNumJobChanges?: number | null;
  simEmploymentType?: string | null;
  simWorkMode?: string | null;
  simAbsenceDaysPerMonth?: number | null;
  simLocationCostLevel?: number | null;
  simCompanySize?: string | null;
  simIndustry?: string | null;
  initialPassword?: string | null;
}

export type UpdateEmployeePayload = Partial<Omit<NewEmployee, 'initialPassword'>> & {
  terminationDate?: string | null;
};

export async function getDepartments() {
  const { data } = await api.get<DepartmentSummary[]>('/employees/departments');
  return data;
}

export async function recordEmployeeAssessment(
  employeeId: string,
  payload: { kpiScore?: number; softSkillScore?: number; notes?: string },
) {
  const { data } = await api.post(`/employees/${encodeURIComponent(employeeId)}/assessments`, payload);
  return data;
}

export async function getManagedEmployees() {
  const { data } = await api.get<ManagedEmployee[]>('/employees');
  return data;
}

export async function getMyEmployeeProfile() {
  const { data } = await api.get<ManagedEmployee>('/employees/me');
  return data;
}

export async function createEmployee(input: NewEmployee) {
  const { data } = await api.post<ManagedEmployee>('/employees', input);
  return data;
}

export async function updateEmployee(id: string, input: UpdateEmployeePayload) {
  const { data } = await api.patch<ManagedEmployee>(`/employees/${encodeURIComponent(id)}`, input);
  return data;
}

export async function updateEmployeeSalary(input: { id: string; baseSalary: number }) {
  const { data } = await api.patch<ManagedEmployee>(`/employees/${encodeURIComponent(input.id)}/salary`, {
    baseSalary: input.baseSalary,
  });
  return data;
}

export async function deactivateEmployee(id: string, terminationDate?: string) {
  const params = terminationDate ? { termination_date: terminationDate } : undefined;
  const { data } = await api.delete<ManagedEmployee>(`/employees/${encodeURIComponent(id)}`, { params });
  return data;
}

export async function restoreEmployee(id: string) {
  const { data } = await api.post<ManagedEmployee>(`/employees/${encodeURIComponent(id)}/restore`);
  return data;
}

export async function importEmployees(file: File) {
  const form = new FormData();
  form.append('file', file);
  const { data } = await api.post<{ createdCount: number; employees: ManagedEmployee[] }>('/employees/import', form);
  return data;
}
