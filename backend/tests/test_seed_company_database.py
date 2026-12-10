from datetime import date

from app.core.departments import FIXED_DEPARTMENTS
from app.services.employee_level import infer_level_from_experience
from scripts.seed_company_database import build_company_dataset


def test_build_20_employee_two_period_dataset_integrity() -> None:
    bundle = build_company_dataset(
        count=20,
        seed=42,
        terminated_count=2,
        reference_date=date(2026, 12, 7),
    )

    # 1. Core counts
    assert len(bundle.employees) == 20
    assert len(bundle.departments) == 4
    assert len(bundle.pay_periods) == 2
    assert bundle.pay_periods[0].id == "2026-10"
    assert bundle.pay_periods[0].status == "approved"
    assert bundle.pay_periods[1].id == "2026-11"
    assert bundle.pay_periods[1].status == "draft"
    assert len(bundle.users) == 21  # 1 hr + 20 employee/manager accounts
    assert len(bundle.contracts) == 20
    assert len(bundle.attendance_records) >= 600
    assert len(bundle.leave_requests) >= 10
    assert len(bundle.overtime_requests) >= 10
    assert len(bundle.payroll_proposals) == 5

    # 2. Unique emails, all 5 auto-levels covered, strict ML feature invariants
    emails = [emp.email for emp in bundle.employees]
    assert len(set(emails)) == 20
    levels = {emp.level for emp in bundle.employees}
    assert {"Fresher", "Junior", "Mid", "Senior", "Lead"}.issubset(levels)

    # 2b. All 4 fixed departments each have 1 dedicated manager + 4 employees
    assert tuple(d.name for d in bundle.departments) == FIXED_DEPARTMENTS
    managers = [emp for emp in bundle.employees if emp.role == "manager"]
    assert len(managers) == 4
    mgr_by_dept = {m.department: m for m in managers}
    assert set(mgr_by_dept.keys()) == set(FIXED_DEPARTMENTS)
    for dept in FIXED_DEPARTMENTS:
        dept_members = [e for e in bundle.employees if e.department == dept]
        assert len(dept_members) == 5
        dept_mgr = mgr_by_dept[dept]
        assert dept_mgr.manager_id is None
        for member in dept_members:
            if member.id != dept_mgr.id:
                assert member.manager_id == dept_mgr.id

    for emp in bundle.employees:
        assert emp.level == infer_level_from_experience(emp.years_experience)
        assert emp.age is not None and emp.years_experience is not None
        assert emp.age >= emp.years_experience + 18.0
        assert emp.sim_years_at_company is not None
        assert 0.0 <= emp.sim_years_at_company <= emp.years_experience
        assert emp.base_salary >= 9_000_000

    # 3. Terminated employees & new hire lifecycle reflected in payslips across 2 periods
    terminated = [emp for emp in bundle.employees if not emp.is_active]
    assert len(terminated) == 2
    p1_slips = {s.employee_id: s for s in bundle.pay_slips if s.pay_period_id == "2026-10"}
    p2_slips = {s.employee_id: s for s in bundle.pay_slips if s.pay_period_id == "2026-11"}

    # 19 employees in Period 1 (1 hired mid-Period 2), all 20 in Period 2
    assert len(p1_slips) == 19
    assert len(p2_slips) == 20

    for term_emp in terminated:
        assert term_emp.id in p1_slips
        assert term_emp.id in p2_slips
        assert p1_slips[term_emp.id].employee_active_snapshot is True
        assert p2_slips[term_emp.id].employee_active_snapshot is False
        assert p2_slips[term_emp.id].actual_working_days < p2_slips[term_emp.id].standard_working_days

    # 4. Attendance never overlaps approved leave days or post-termination dates
    approved_leave_days: dict[str, set[date]] = {}
    for req in bundle.leave_requests:
        if req.status == "approved":
            days = approved_leave_days.setdefault(req.employee_id, set())
            cur = req.start_date
            while cur <= req.end_date:
                days.add(cur)
                cur = date.fromordinal(cur.toordinal() + 1)

    emp_by_id = {e.id: e for e in bundle.employees}
    for att in bundle.attendance_records:
        emp = emp_by_id[att.employee_id]
        assert att.attendance_date not in approved_leave_days.get(att.employee_id, set())
        if emp.hire_date:
            assert att.attendance_date >= emp.hire_date
        if emp.termination_date:
            assert att.attendance_date <= emp.termination_date

    # 5. Statutory insurance & net salary integrity on every generated payslip
    for slip in bundle.pay_slips:
        assert slip.gross_salary == slip.base_salary + slip.allowances + slip.bonus + slip.overtime_pay
        assert slip.insurance_deduction > 0
        assert slip.net_salary == max(0, slip.gross_salary - slip.insurance_deduction - slip.tax_deduction - slip.other_deductions)


def test_seed_titles_match_career_levels_with_live_ml_metadata() -> None:
    fake_meta = {
        "model_loaded": True,
        "job_titles": [
            "Director of Data Science",
            "Content Marketing Manager",
            "Creative Director",
            "Customer Service Representative",
            "Junior Developer",
            "Software Engineer",
            "Senior Software Engineer",
            "Data Analyst",
            "Product Manager",
            "Copywriter",
        ],
        "title_to_family": {
            "Director of Data Science": "Data",
            "Content Marketing Manager": "Marketing",
            "Creative Director": "Design",
            "Customer Service Representative": "Operations",
            "Junior Developer": "Engineering",
            "Software Engineer": "Engineering",
            "Senior Software Engineer": "Engineering",
            "Data Analyst": "Data",
            "Product Manager": "Product",
            "Copywriter": "Marketing",
        },
        "title_to_seniority": {
            "Director of Data Science": 5,
            "Content Marketing Manager": 3,
            "Creative Director": 5,
            "Customer Service Representative": 1,
            "Junior Developer": 1,
            "Software Engineer": 2,
            "Senior Software Engineer": 4,
            "Data Analyst": 2,
            "Product Manager": 3,
            "Copywriter": 2,
        },
        "categories": {
            "Education Level": ["High School", "Bachelor's", "Master's", "PhD"],
        },
    }
    bundle = build_company_dataset(count=20, seed=42, ml_metadata=fake_meta)
    for emp in bundle.employees:
        low_title = emp.title.lower()
        if emp.level in ("Fresher", "Junior"):
            assert "director" not in low_title
            assert "manager" not in low_title
            assert "senior" not in low_title
        if emp.level == "Mid":
            assert "director" not in low_title
        if (emp.years_experience or 0) < 7.0:
            assert "director" not in low_title
            assert "principal" not in low_title
            assert "chief" not in low_title
