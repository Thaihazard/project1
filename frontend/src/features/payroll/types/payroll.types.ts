export type PayrollStatus = 'draft' | 'processing' | 'approved' | 'paid';

export interface ITaxDeduction {
  name: string;
  amount: number;
}

export interface IPayPeriod {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: PayrollStatus;
}

export interface IPaySlip {
  id: string;
  employeeId: string;
  employeeName: string;
  department?: string;
  title?: string;
  level?: string;
  employeeActive?: boolean;
  payPeriodId: string;
  payPeriodName?: string;
  baseSalary: number;
  allowances: number;
  bonus: number;
  overtimePay: number;
  grossSalary: number;
  taxDeduction: number;
  insuranceDeduction: number;
  otherDeductions: number;
  taxableIncome?: number;
  taxBreakdown?: ITaxDeduction[];
  insuranceBreakdown?: ITaxDeduction[];
  standardWorkingDays?: number | null;
  actualWorkingDays?: number | null;
  unpaidLeaveDays?: number;
  overtimeHours?: number;
  netSalary: number;
  status: PayrollStatus;
  issueDate?: string;
}

export interface IPayrollSummary {
  employeeCount: number;
  totalGross: number;
  totalNet: number;
  totalTax: number;
}

export interface ICalculatePayrollRequest {
  payPeriodId: string;
}

export interface ISyncPayrollMLResult {
  payPeriodId: string;
  rowsSubmitted: number;
  rowsAdded: number;
  totalTrainingRows: number | null;
  retrainStarted: boolean;
  message: string;
}
