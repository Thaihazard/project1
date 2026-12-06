from datetime import date

from app.models.payroll import PaySlip
from app.services.payroll_calculator import (
    BHXH_BHYT_SALARY_CAP,
    compute_employee_insurance,
    compute_progressive_pit,
    count_business_days,
    recalculate_slip,
)


def test_count_business_days() -> None:
    # Mon 2026-10-05 to Fri 2026-10-09 = 5 working days
    assert count_business_days(date(2026, 10, 5), date(2026, 10, 9)) == 5
    # Mon 2026-10-05 to Sun 2026-10-11 = still 5 working days
    assert count_business_days(date(2026, 10, 5), date(2026, 10, 11)) == 5


def test_compute_employee_insurance_regular_and_capped() -> None:
    total, breakdown = compute_employee_insurance(20_000_000)
    assert total == 2_100_000  # 10.5%
    assert len(breakdown) == 3

    # Above BHXH/BHYT cap (46.8M) but below BHTN cap (99.2M)
    capped_total, _ = compute_employee_insurance(60_000_000)
    expected = round(BHXH_BHYT_SALARY_CAP * 0.08) + round(BHXH_BHYT_SALARY_CAP * 0.015) + round(60_000_000 * 0.01)
    assert capped_total == expected


def test_progressive_pit_brackets() -> None:
    assert compute_progressive_pit(0) == (0, [])
    tax_5m, b1 = compute_progressive_pit(5_000_000)
    assert tax_5m == 250_000
    assert len(b1) == 1

    # 12M taxable: 5M*5% (250k) + 5M*10% (500k) + 2M*15% (300k) = 1,050,000
    tax_12m, b3 = compute_progressive_pit(12_000_000)
    assert tax_12m == 1_050_000
    assert len(b3) == 3


def test_recalculate_slip_full_formula_with_dependents_and_exemptions() -> None:
    slip = PaySlip(
        id="PS-TEST",
        employee_id="EMP-1",
        pay_period_id="2026-10",
        base_salary=25_000_000,
        allowances=1_000_000,
        bonus=2_000_000,
        overtime_pay=1_500_000,
        other_deductions=0,
    )
    # Gross = 29,500,000
    # Insurance = 10.5% of 25M = 2,625,000
    # Exempt: meal 730,000 + OT premium 500,000 = 1,230,000
    # Assessable = 29,500,000 - 1,230,000 = 28,270,000
    # Family deduction (1 dependent) = 11,000,000 + 4,400,000 = 15,400,000
    # Taxable = 28,270,000 - 2,625,000 - 15,400,000 = 10,245,000
    # PIT: 5M*5% (250,000) + 5M*10% (500,000) + 245,000*15% (36,750) = 786,750
    recalculate_slip(
        slip,
        dependents_count=1,
        meal_allowance_exempt=730_000,
        overtime_exempt=500_000,
    )
    assert slip.gross_salary == 29_500_000
    assert slip.insurance_deduction == 2_625_000
    assert slip.taxable_income == 10_245_000
    assert slip.tax_deduction == 786_750
    assert slip.net_salary == 29_500_000 - 2_625_000 - 786_750
    assert len(slip.tax_breakdown) == 3
    assert len(slip.insurance_breakdown) == 3
