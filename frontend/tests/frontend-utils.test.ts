import test from 'node:test';
import assert from 'node:assert/strict';

import { inferLevelFromExperience } from '../src/features/employees/utils/level.ts';
import { calculatePayrollTotals } from '../src/features/payroll/utils/payroll-calculator.ts';
import { formatVnd } from '../src/utils/currency.ts';
import { getPaginationWindow, paginateItems } from '../src/utils/pagination.ts';
import { dictionaries, translate } from '../src/i18n/translate.ts';
import {
  computeDonutSegments,
  computeLargestRemainderPercents,
  normalizePredictionAge,
  normalizePredictionExperience,
} from '../src/utils/chart.ts';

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

test('paginateItems slices items and clamps out-of-range pages', () => {
  const rows = Array.from({ length: 25 }, (_, i) => i + 1);
  const p1 = paginateItems(rows, 1, 10);
  assert.deepEqual(p1.items, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(p1.totalPages, 3);
  assert.equal(p1.startItem, 1);
  assert.equal(p1.endItem, 10);

  const p3 = paginateItems(rows, 99, 10);
  assert.equal(p3.page, 3);
  assert.deepEqual(p3.items, [21, 22, 23, 24, 25]);
  assert.equal(p3.startItem, 21);
  assert.equal(p3.endItem, 25);

  const empty = paginateItems([], 2, 10);
  assert.equal(empty.page, 1);
  assert.equal(empty.totalPages, 1);
  assert.equal(empty.startItem, 0);
  assert.equal(empty.endItem, 0);
});

test('getPaginationWindow renders compact numbered tokens with ellipsis', () => {
  assert.deepEqual(getPaginationWindow(1, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(getPaginationWindow(1, 12), [1, 2, 3, 4, 5, 'ellipsis', 12]);
  assert.deepEqual(getPaginationWindow(6, 12), [1, 'ellipsis', 5, 6, 7, 'ellipsis', 12]);
  assert.deepEqual(getPaginationWindow(12, 12), [1, 'ellipsis', 8, 9, 10, 11, 12]);
});

test('i18n dictionaries vi and en have identical keys and working interpolation', () => {
  const viKeys = Object.keys(dictionaries.vi).sort();
  const enKeys = Object.keys(dictionaries.en).sort();
  assert.deepEqual(enKeys, viKeys);
  for (const key of viKeys) {
    assert.ok(dictionaries.vi[key as keyof typeof dictionaries.vi].trim().length > 0, `Empty vi key: ${key}`);
    assert.ok(dictionaries.en[key as keyof typeof dictionaries.en].trim().length > 0, `Empty en key: ${key}`);
  }
  assert.equal(
    translate('en', 'pagination.showing', { start: 1, end: 10, total: 50, label: 'employees' }),
    'Showing 1–10 of 50 employees',
  );
  assert.equal(
    translate('vi', 'pagination.showing', { start: 1, end: 10, total: 50, label: 'nhân viên' }),
    'Hiển thị 1–10 / 50 nhân viên',
  );
});

test('computeLargestRemainderPercents sums to 100 for positive totals and 0 for empty', () => {
  assert.deepEqual(computeLargestRemainderPercents([6, 8, 4]), [33, 45, 22]);
  assert.equal(computeLargestRemainderPercents([6, 8, 4]).reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(computeLargestRemainderPercents([1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(computeLargestRemainderPercents([0, 10, 0]), [0, 100, 0]);
  assert.deepEqual(computeLargestRemainderPercents([0, 0, 0]), [0, 0, 0]);
});

test('computeDonutSegments produces exact full circumference with non-positive offsets', () => {
  const r = 56;
  const circ = 2 * Math.PI * r;
  const segs = computeDonutSegments([6, 8, 4], r, 2.5);

  // Total raw arc lengths equal exact circumference
  const totalLen = segs.reduce((acc, s) => acc + s.length, 0);
  assert.ok(Math.abs(totalLen - circ) < 1e-6);

  // First segment starts cleanly at 0 (12 o'clock after -90deg rotation), never positive
  assert.equal(segs[0].dashOffset, 0);
  for (const s of segs) {
    assert.ok(s.dashOffset <= 0, `Expected dashOffset <= 0, got ${s.dashOffset}`);
  }

  // Exact proportions match 6/18, 8/18, 4/18
  assert.ok(Math.abs(segs[0].exactPct - (6 / 18) * 100) < 1e-6);
  assert.ok(Math.abs(segs[1].exactPct - (8 / 18) * 100) < 1e-6);
  assert.ok(Math.abs(segs[2].exactPct - (4 / 18) * 100) < 1e-6);

  // Single 100% segment closes cleanly with zero gap
  const single = computeDonutSegments([0, 12, 0], r, 2.5);
  assert.ok(Math.abs(single[1].dashLength - circ) < 1e-6);
  assert.equal(single[0].dashLength, 0);
  assert.equal(single[2].dashLength, 0);
});

test('normalizePredictionAge and normalizePredictionExperience round decimal profile values cleanly', () => {
  assert.equal(normalizePredictionAge(34.7), 35);
  assert.equal(normalizePredictionAge(15.2), 18);
  assert.equal(normalizePredictionAge(80), 65);
  assert.equal(normalizePredictionAge(null, 29), 29);

  assert.equal(normalizePredictionExperience(9.1, 35), 9);
  assert.equal(normalizePredictionExperience(9.3, 35), 9.5);
  assert.equal(normalizePredictionExperience(25, 30), 12); // clamped to 30 - 18
  assert.equal(normalizePredictionExperience(-2, 25), 0);
});
