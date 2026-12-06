import test from 'node:test';
import assert from 'node:assert/strict';

import { inferLevelFromExperience } from '../src/features/employees/utils/level.ts';
import { calculatePayrollTotals } from '../src/features/payroll/utils/payroll-calculator.ts';
import { formatVnd } from '../src/utils/currency.ts';

test('inferLevelFromExperience maps all experience thresholds correctly', () => {
  assert.equal(inferLevelFromExperience(null), 'Fresher');
  assert.equal(inferLevelFromExperience(0), 'Fresher');
  assert.equal(inferLevelFromExperience(0.9), 'Fresher');
  assert.equal(inferLevelFromExperience(1), 'Junior');
  assert.equal(inferLevelFromExperience(1.9), 'Junior');
  assert.equal(inferLevelFromExperience(2), 'Mid');
  assert.equal(inferLevelFromExperience(2.9), 'Mid');
  assert.equal(inferLevelFromExperience(3), 'Senior');
  assert.equal(inferLevelFromExperience(4.9), 'Senior');
  assert.equal(inferLevelFromExperience(5), 'Lead');
  assert.equal(inferLevelFromExperience(10), 'Lead');
});

test('calculatePayrollTotals sums employee count, gross, net, and tax', () => {
  const totals = calculatePayrollTotals([
    {
      id: 'PS-1',
      employeeId: 'EMP-1',
      employeeName: 'Nguyen Van A',
      payPeriodId: '2026-11',
      baseSalary: 20_000_000,
      allowances: 1_000_000,
      bonus: 500_000,
      overtimePay: 0,
      grossSalary: 21_500_000,
      taxDeduction: 400_000,
      insuranceDeduction: 2_100_000,
      otherDeductions: 0,
      netSalary: 19_000_000,
      status: 'draft',
    },
    {
      id: 'PS-2',
      employeeId: 'EMP-2',
      employeeName: 'Tran Thi B',
      payPeriodId: '2026-11',
      baseSalary: 30_000_000,
      allowances: 0,
      bonus: 0,
      overtimePay: 1_000_000,
      grossSalary: 31_000_000,
      taxDeduction: 1_200_000,
      insuranceDeduction: 3_150_000,
      otherDeductions: 0,
      netSalary: 26_650_000,
      status: 'approved',
    },
  ]);

  assert.equal(totals.employeeCount, 2);
  assert.equal(totals.totalGross, 52_500_000);
  assert.equal(totals.totalTax, 1_600_000);
  assert.equal(totals.totalNet, 45_650_000);
});

test('formatVnd formats currency with VNĐ suffix', () => {
  assert.match(formatVnd(25_000_000), /25[.,]000[.,]000 VNĐ/);
});
