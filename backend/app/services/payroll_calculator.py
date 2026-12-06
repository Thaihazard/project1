"""Statutory Vietnam payroll calculation engine (working days, OT, insurance, 7-bracket PIT)."""
from __future__ import annotations

from datetime import date, timedelta

from app.models.payroll import PaySlip

# Vietnam statutory constants (configurable defaults)
BHXH_RATE = 0.08
BHYT_RATE = 0.015
BHTN_RATE = 0.01
BHXH_BHYT_SALARY_CAP = 46_800_000  # 20 x 2,340,000 VND base salary
BHTN_SALARY_CAP = 99_200_000  # 20 x 4,960,000 VND Region I min wage

PERSONAL_DEDUCTION = 11_000_000
DEPENDENT_DEDUCTION = 4_400_000
MEAL_ALLOWANCE_EXEMPT_CAP = 730_000

# 7 progressive PIT brackets (upper bound in VND, tax rate)
PIT_BRACKETS: list[tuple[int | None, float, str]] = [
    (5_000_000, 0.05, "Bậc 1 (đến 5 triệu · 5%)"),
    (10_000_000, 0.10, "Bậc 2 (5 – 10 triệu · 10%)"),
    (18_000_000, 0.15, "Bậc 3 (10 – 18 triệu · 15%)"),
    (32_000_000, 0.20, "Bậc 4 (18 – 32 triệu · 20%)"),
    (52_000_000, 0.25, "Bậc 5 (32 – 52 triệu · 25%)"),
    (80_000_000, 0.30, "Bậc 6 (52 – 80 triệu · 30%)"),
    (None, 0.35, "Bậc 7 (trên 80 triệu · 35%)"),
]


def count_business_days(start: date, end: date) -> int:
    """Count Monday-Friday working days inclusive between start and end."""
    if end < start:
        return 0
    total = 0
    cursor = start
    while cursor <= end:
        if cursor.weekday() < 5:
            total += 1
        cursor += timedelta(days=1)
    return total


def count_overlap_business_days(start_a: date, end_a: date, start_b: date, end_b: date) -> int:
    """Count overlapping Monday-Friday working days between two date ranges."""
    overlap_start = max(start_a, start_b)
    overlap_end = min(end_a, end_b)
    return count_business_days(overlap_start, overlap_end)


def compute_employee_insurance(insurance_base: int) -> tuple[int, list[dict[str, int | str]]]:
    """Compute employee compulsory insurance (8% BHXH + 1.5% BHYT + 1% BHTN) with statutory caps."""
    base = max(0, int(insurance_base))
    if base == 0:
        return 0, []
    bhxh_base = min(base, BHXH_BHYT_SALARY_CAP)
    bhtn_base = min(base, BHTN_SALARY_CAP)
    bhxh = round(bhxh_base * BHXH_RATE)
    bhyt = round(bhxh_base * BHYT_RATE)
    bhtn = round(bhtn_base * BHTN_RATE)
    total = bhxh + bhyt + bhtn
    breakdown: list[dict[str, int | str]] = [
        {"name": "BHXH (8%)", "amount": bhxh},
        {"name": "BHYT (1,5%)", "amount": bhyt},
        {"name": "BHTN (1%)", "amount": bhtn},
    ]
    return total, breakdown


def compute_progressive_pit(taxable_income: int) -> tuple[int, list[dict[str, int | str]]]:
    """Compute Vietnam 7-bracket progressive Personal Income Tax and itemized breakdown."""
    income = max(0, int(taxable_income))
    if income == 0:
        return 0, []
    prev_limit = 0
    total_tax = 0
    breakdown: list[dict[str, int | str]] = []
    for upper, rate, label in PIT_BRACKETS:
        if income <= prev_limit:
            break
        slice_amount = (min(income, upper) - prev_limit) if upper is not None else (income - prev_limit)
        if slice_amount > 0:
            bracket_tax = round(slice_amount * rate)
            total_tax += bracket_tax
            breakdown.append({"name": label, "amount": bracket_tax})
        if upper is None:
            break
        prev_limit = upper
    return total_tax, breakdown


def recalculate_slip(
    slip: PaySlip,
    *,
    dependents_count: int = 0,
    meal_allowance_exempt: int = 0,
    overtime_exempt: int = 0,
    insurance_base: int | None = None,
) -> None:
    """Recalculate gross, compulsory insurance (10.5%), 7-bracket PIT, and net salary."""
    gross = max(0, int(slip.base_salary) + int(slip.allowances) + int(slip.bonus) + int(slip.overtime_pay))
    slip.gross_salary = gross

    ins_base = int(insurance_base) if insurance_base is not None else int(slip.base_salary)
    ins_total, ins_breakdown = compute_employee_insurance(ins_base)
    slip.insurance_deduction = ins_total
    slip.insurance_breakdown = ins_breakdown

    exempt_meal = min(max(0, int(meal_allowance_exempt)), MEAL_ALLOWANCE_EXEMPT_CAP)
    exempt_ot = max(0, int(overtime_exempt))
    assessable_income = max(0, gross - exempt_meal - exempt_ot)
    family_deduction = PERSONAL_DEDUCTION + max(0, int(dependents_count)) * DEPENDENT_DEDUCTION
    taxable_income = max(0, assessable_income - ins_total - family_deduction)
    slip.taxable_income = taxable_income

    tax_total, tax_breakdown = compute_progressive_pit(taxable_income)
    slip.tax_deduction = tax_total
    slip.tax_breakdown = tax_breakdown

    slip.net_salary = max(0, gross - ins_total - tax_total - max(0, int(slip.other_deductions)))
