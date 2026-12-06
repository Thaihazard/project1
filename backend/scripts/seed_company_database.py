"""Seed a complete, cross-consistent 20-employee HR/Payroll database spanning 2 payroll periods.

Usage:
    # Docker (PostgreSQL) — replace demo data with full 20-employee 2-period dataset
    docker compose exec backend python -m scripts.seed_company_database --reset

    # Local (SQLite)
    cd backend && python -m scripts.seed_company_database --reset

    # Preview without modifying the database
    python -m scripts.seed_company_database --dry-run
"""
from __future__ import annotations

import argparse
import asyncio
import calendar
import csv
import hashlib
import random
import secrets
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

import httpx
from sqlalchemy import delete, select

from app.core.config import settings
from app.models import (
    AIPrediction,
    AttendanceRecord,
    BenefitEnrollment,
    BenefitOffering,
    Contract,
    Department,
    Employee,
    EmployeeCompensationHistory,
    EmployeePerformanceAssessment,
    LeaveRequest,
    OvertimeRequest,
    PayPeriod,
    PaySlip,
    PayrollProposal,
    User,
)
from app.services.employee_level import infer_level_from_experience
from app.services.payroll_calculator import (
    MEAL_ALLOWANCE_EXEMPT_CAP,
    count_business_days,
    count_overlap_business_days,
    recalculate_slip,
)

VN_TZ = timezone(timedelta(hours=7))

DEPARTMENTS = [
    ("DEPT-ENG", "Engineering"),
    ("DEPT-DATA", "Data Platform"),
    ("DEPT-PROD", "Product"),
    ("DEPT-OPS", "Business Operations"),
]

# Realistic Vietnamese names with gender matching the ML Gender feature
NAME_POOL: list[tuple[str, str, str]] = [
    ("Nguyễn Minh Tuấn", "nguyen.minh.tuan", "Male"),
    ("Trần Thị Lan Anh", "tran.thi.lan.anh", "Female"),
    ("Lê Hoàng Nam", "le.hoang.nam", "Male"),
    ("Phạm Thu Hà", "pham.thu.ha", "Female"),
    ("Hoàng Đức Mạnh", "hoang.duc.manh", "Male"),
    ("Vũ Thị Mai Phương", "vu.thi.mai.phuong", "Female"),
    ("Đặng Quốc Bảo", "dang.quoc.bao", "Male"),
    ("Bùi Ngọc Diệp", "bui.ngoc.diep", "Female"),
    ("Đỗ Quang Huy", "do.quang.huy", "Male"),
    ("Ngô Thị Thanh Thảo", "ngo.thi.thanh.thao", "Female"),
    ("Dương Văn Khánh", "duong.van.khanh", "Male"),
    ("Lý Thị Kim Ngân", "ly.thi.kim.ngan", "Female"),
    ("Tạ Hữu Phước", "ta.huu.phuoc", "Male"),
    ("Mai Thị Hồng Nhung", "mai.thi.hong.nhung", "Female"),
    ("Trịnh Công Sơn", "trinh.cong.son", "Male"),
    ("Phan Thị Mỹ Linh", "phan.thi.my.linh", "Female"),
    ("Võ Thành Đạt", "vo.thanh.dat", "Male"),
    ("Chu Thị Hải Yến", "chu.thi.hai.yen", "Female"),
    ("Lương Gia Hưng", "luong.gia.hung", "Male"),
    ("Đinh Thị Quỳnh Trang", "dinh.thi.quynh.trang", "Female"),
    ("Tô Anh Quân", "to.anh.quan", "Male"),
    ("Hà Thị Bích Ngọc", "ha.thi.bich.ngoc", "Female"),
    ("Kiều Minh Khôi", "kieu.minh.khoi", "Male"),
    ("Cao Thị Minh Thư", "cao.thi.minh.thu", "Female"),
]

# Standard Salary_Data.csv titles mapped to (Job_Family, Seniority_Level, Department)
FALLBACK_TITLE_SPECS: list[tuple[str, str, int, str]] = [
    ("Junior Developer", "Engineering", 1, "Engineering"),
    ("Software Engineer", "Engineering", 2, "Engineering"),
    ("Senior Software Engineer", "Engineering", 4, "Engineering"),
    ("Director of Engineering", "Engineering", 5, "Engineering"),
    ("Data Analyst", "Data", 2, "Data Platform"),
    ("Data Scientist", "Data", 3, "Data Platform"),
    ("Senior Data Scientist", "Data", 4, "Data Platform"),
    ("Product Manager", "Product", 3, "Product"),
    ("UX Designer", "Design", 2, "Product"),
    ("Project Manager", "Management", 3, "Product"),
    ("Business Analyst", "Operations", 2, "Business Operations"),
    ("Financial Analyst", "Finance", 2, "Business Operations"),
    ("Operations Manager", "Operations", 4, "Business Operations"),
    ("Marketing Manager", "Marketing", 3, "Business Operations"),
    ("HR Manager", "HR", 4, "Business Operations"),
]

EDUCATION_LEVELS = ["High School", "Bachelor's", "Master's", "PhD"]
WORK_MODES = ["Onsite", "Hybrid", "Remote"]
EMPLOYMENT_TYPES = ["Full-time", "Contract"]
COMPANY_SIZES = ["51-500", "500+"]
INDUSTRIES = ["Technology", "Finance", "E-commerce"]

LEAVE_REASONS = {
    "annual": ["Nghỉ phép năm cùng gia đình", "Giải quyết việc cá nhân", "Du lịch định kỳ"],
    "sick": ["Khám sức khỏe và nghỉ ốm theo chỉ định", "Sốt siêu vi cần nghỉ dưỡng"],
    "personal": ["Việc gia đình đột xuất", "Làm thủ tục hành chính"],
    "unpaid": ["Nghỉ không lương giải quyết việc riêng", "Chăm sóc người thân"],
}

OT_REASONS = [
    "Triển khai bản phát hành production",
    "Xử lý sự cố hiệu năng hệ thống dữ liệu",
    "Hoàn thiện báo cáo chốt kỳ cho ban giám đốc",
    "Kiểm thử tích hợp trước ngày bàn giao sprint",
    "Hỗ trợ khách hàng doanh nghiệp nâng cấp hệ thống",
]


def _default_hash_password(password: str) -> str:
    """PBKDF2-SHA256 hash matching app.core.security.hash_password format exactly."""
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 310_000)
    return f"pbkdf2_sha256${salt.hex()}${digest.hex()}"


def _month_bounds(year: int, month: int) -> tuple[date, date]:
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, 1), date(year, month, last_day)


def _shift_month(ref: date, delta_months: int) -> tuple[int, int]:
    total = ref.year * 12 + (ref.month - 1) + delta_months
    return divmod(total, 12)[0], (total % 12) + 1


def _working_days_in_range(start: date, end: date) -> list[date]:
    days: list[date] = []
    cursor = start
    while cursor <= end:
        if cursor.weekday() < 5:
            days.append(cursor)
        cursor += timedelta(days=1)
    return days


def _saturdays_in_range(start: date, end: date) -> list[date]:
    days: list[date] = []
    cursor = start
    while cursor <= end:
        if cursor.weekday() == 5:
            days.append(cursor)
        cursor += timedelta(days=1)
    return days


@dataclass
class SeedBundle:
    departments: list[Department] = field(default_factory=list)
    benefit_offerings: list[BenefitOffering] = field(default_factory=list)
    employees: list[Employee] = field(default_factory=list)
    users: list[User] = field(default_factory=list)
    contracts: list[Contract] = field(default_factory=list)
    benefit_enrollments: list[BenefitEnrollment] = field(default_factory=list)
    pay_periods: list[PayPeriod] = field(default_factory=list)
    leave_requests: list[LeaveRequest] = field(default_factory=list)
    overtime_requests: list[OvertimeRequest] = field(default_factory=list)
    attendance_records: list[AttendanceRecord] = field(default_factory=list)
    pay_slips: list[PaySlip] = field(default_factory=list)
    compensation_history: list[EmployeeCompensationHistory] = field(default_factory=list)
    performance_assessments: list[EmployeePerformanceAssessment] = field(default_factory=list)
    payroll_proposals: list[PayrollProposal] = field(default_factory=list)

    def summary(self) -> dict[str, int]:
        return {
            "departments": len(self.departments),
            "benefit_offerings": len(self.benefit_offerings),
            "employees": len(self.employees),
            "users": len(self.users),
            "contracts": len(self.contracts),
            "benefit_enrollments": len(self.benefit_enrollments),
            "pay_periods": len(self.pay_periods),
            "attendance_records": len(self.attendance_records),
            "leave_requests": len(self.leave_requests),
            "overtime_requests": len(self.overtime_requests),
            "pay_slips": len(self.pay_slips),
            "compensation_history": len(self.compensation_history),
            "performance_assessments": len(self.performance_assessments),
            "payroll_proposals": len(self.payroll_proposals),
        }


def _build_title_pool(ml_metadata: dict[str, Any] | None) -> list[tuple[str, str, int, str]]:
    """Build (title, job_family, seniority_level, department) specs synced with ml_service if loaded."""
    if not ml_metadata or not ml_metadata.get("model_loaded"):
        return list(FALLBACK_TITLE_SPECS)

    titles = ml_metadata.get("job_titles") or []
    t2f = ml_metadata.get("title_to_family") or {}
    t2s = ml_metadata.get("title_to_seniority") or {}
    if not titles:
        return list(FALLBACK_TITLE_SPECS)

    dept_by_family = {
        "engineering": "Engineering",
        "software": "Engineering",
        "it": "Engineering",
        "data": "Data Platform",
        "analytics": "Data Platform",
        "product": "Product",
        "design": "Product",
        "management": "Product",
    }
    specs: list[tuple[str, str, int, str]] = []
    for title in titles:
        family = str(t2f.get(title, "General"))
        seniority = int(t2s.get(title, 2))
        dept = "Business Operations"
        fam_lower = family.lower()
        for key, mapped_dept in dept_by_family.items():
            if key in fam_lower:
                dept = mapped_dept
                break
        specs.append((str(title), family, seniority, dept))
    return specs


_EXEC_OR_MGR_KEYWORDS = ("director", "vp", "chief", "ceo", "cto", "cfo", "head", "manager", "lead", "principal", "senior", "sr.")
_EXEC_ONLY_KEYWORDS = ("director", "vp", "chief", "ceo", "cto", "cfo", "head", "principal")
_JUNIOR_KEYWORDS = ("junior", "jr.", "intern", "entry", "trainee", "assistant", "rep", "representative", "associate", "coordinator")


def _pick_title_for_level(
    title_specs: list[tuple[str, str, int, str]],
    level: str,
    idx: int,
    *,
    years_exp: float = 0.0,
    is_manager: bool = False,
    preferred_dept: str | None = None,
) -> tuple[str, str, int, str]:
    """Select a Job Title whose seniority_level and title keywords match career level and years of experience."""

    def _has_any(title: str, keywords: tuple[str, ...]) -> bool:
        low = title.lower()
        return any(kw in low for kw in keywords)

    def _matches(spec: tuple[str, str, int, str], strict: bool) -> bool:
        title, _fam, sen, _dept = spec
        # Never assign executive/principal titles to employees with < 7 years experience
        if years_exp < 7.0 and _has_any(title, _EXEC_ONLY_KEYWORDS):
            return False
        if level == "Fresher":
            if _has_any(title, _EXEC_OR_MGR_KEYWORDS):
                return False
            return (sen <= 1) if strict else (sen <= 2)
        if level == "Junior":
            if _has_any(title, _EXEC_OR_MGR_KEYWORDS):
                return False
            return (sen in (1, 2)) if strict else (sen <= 2)
        if level == "Mid":
            if _has_any(title, _EXEC_ONLY_KEYWORDS):
                return False
            if strict and _has_any(title, ("senior", "sr.", "junior", "intern", "manager", "lead")):
                return False
            return (sen in (2, 3)) if strict else (sen <= 3)
        if level == "Senior":
            if _has_any(title, ("junior", "jr.", "intern", "entry", "trainee")):
                return False
            if not is_manager and _has_any(title, ("manager",)):
                return False
            return (sen in (2, 3, 4)) if strict else (sen >= 2)
        # Lead
        if _has_any(title, ("junior", "jr.", "intern", "entry", "trainee")):
            return False
        return (sen >= 3) if strict else (sen >= 2)

    base_pool = [s for s in title_specs if not preferred_dept or s[3] == preferred_dept] or title_specs
    for pool in (base_pool, title_specs):
        strict_matches = [s for s in pool if _matches(s, strict=True)]
        if strict_matches:
            return strict_matches[idx % len(strict_matches)]
    for pool in (base_pool, title_specs):
        relaxed_matches = [s for s in pool if _matches(s, strict=False)]
        if relaxed_matches:
            return relaxed_matches[idx % len(relaxed_matches)]
    return FALLBACK_TITLE_SPECS[idx % len(FALLBACK_TITLE_SPECS)]


def _pick_salary_vnd(level: str, rng: random.Random, skew: str) -> int:
    """Generate realistic Vietnam monthly base salary (VND) rounded to 500,000 VND with moderate market variance."""
    bands = {
        "Fresher": (11_500_000, 15_000_000),
        "Junior": (15_500_000, 20_500_000),
        "Mid": (21_500_000, 28_500_000),
        "Senior": (30_000_000, 41_000_000),
        "Lead": (46_000_000, 62_000_000),
    }
    low, high = bands.get(level, (20_000_000, 30_000_000))
    raw = rng.uniform(low, high)
    if skew == "underpaid":
        raw *= 0.90
    elif skew == "overpaid":
        raw *= 1.12
    return max(10_000_000, int(round(raw / 500_000) * 500_000))


def build_company_dataset(
    *,
    count: int = 20,
    seed: int = 42,
    terminated_count: int = 2,
    reference_date: date | None = None,
    ml_metadata: dict[str, Any] | None = None,
    password_hasher: Callable[[str], str] = _default_hash_password,
    admin_password: str | None = None,
    manager_password: str | None = None,
    employee_password: str | None = None,
) -> SeedBundle:
    """Build a complete, cross-consistent HR + 2-period Payroll dataset in memory."""
    if count < 5:
        raise ValueError("count must be at least 5")
    rng = random.Random(seed)
    ref = reference_date or date.today()
    admin_pwd = admin_password or settings.demo_admin_password
    mgr_pwd = manager_password or settings.demo_manager_password
    emp_pwd = employee_password or settings.demo_employee_password

    # Two most recent complete monthly payroll periods: Period 1 (approved), Period 2 (draft)
    p1_y, p1_m = _shift_month(ref, -2)
    p2_y, p2_m = _shift_month(ref, -1)
    p1_start, p1_end = _month_bounds(p1_y, p1_m)
    p2_start, p2_end = _month_bounds(p2_y, p2_m)

    period_1 = PayPeriod(
        id=f"{p1_y:04d}-{p1_m:02d}",
        name=f"Tháng {p1_m:02d}/{p1_y:04d}",
        start_date=p1_start,
        end_date=p1_end,
        status="approved",
    )
    period_2 = PayPeriod(
        id=f"{p2_y:04d}-{p2_m:02d}",
        name=f"Tháng {p2_m:02d}/{p2_y:04d}",
        start_date=p2_start,
        end_date=p2_end,
        status="draft",
    )

    bundle = SeedBundle(
        departments=[Department(id=dept_id, name=name) for dept_id, name in DEPARTMENTS],
        benefit_offerings=[
            BenefitOffering(
                id="BEN-MEAL",
                name="Hỗ trợ ăn ca",
                benefit_type="allowance",
                description="Phụ cấp bữa ăn theo ngày làm việc (miễn thuế TNCN tối đa 730.000 ₫/tháng).",
                employer_contribution=730_000,
                employee_contribution=0,
            ),
            BenefitOffering(
                id="BEN-HEALTH",
                name="Bảo hiểm sức khỏe bổ sung",
                benefit_type="insurance",
                description="Gói bảo hiểm sức khỏe PVI / Bảo Việt hàng năm cho nhân viên chính thức.",
                employer_contribution=500_000,
                employee_contribution=0,
            ),
            BenefitOffering(
                id="BEN-LEARNING",
                name="Ngân sách đào tạo & chứng chỉ",
                benefit_type="development",
                description="Hỗ trợ thi chứng chỉ chuyên môn và khóa học kỹ năng.",
                employer_contribution=2_000_000,
                employee_contribution=0,
            ),
        ],
        pay_periods=[period_1, period_2],
    )

    hr_user = User(
        id="USR-HR-001",
        username="hr",
        email="hr@comphub.local",
        password_hash=password_hasher(admin_pwd),
        role="hr",
        employee_id=None,
    )
    bundle.users.append(hr_user)

    title_specs = _build_title_pool(ml_metadata)
    categories = (ml_metadata or {}).get("categories") or {}
    edu_pool = [e for e in (categories.get("Education Level") or EDUCATION_LEVELS) if e.strip()]
    work_mode_pool = categories.get("sim_work_mode") or WORK_MODES
    emp_type_pool = categories.get("sim_employment_type") or EMPLOYMENT_TYPES
    comp_size_pool = categories.get("sim_company_size") or COMPANY_SIZES
    industry_pool = categories.get("sim_industry") or INDUSTRIES

    # Experience distribution across all 5 auto-level buckets:
    # Fresher (<1), Junior (1..<2), Mid (2..<3), Senior (3..<5), Lead (>=5)
    bucket_ranges = [
        (0.2, 0.9),   # Fresher
        (1.0, 1.8),   # Junior
        (2.0, 2.9),   # Mid
        (3.1, 4.8),   # Senior
        (5.5, 11.0),  # Lead
    ]
    # Reserve first 3 slots for Lead/Senior managers across departments
    manager_indices = {0, 1, 2}
    # Reserve last `terminated_count` slots for employees who terminate mid-Period 2
    terminated_count = max(0, min(terminated_count, count - 4))
    terminated_indices = set(range(count - terminated_count, count))
    # Reserve 1 slot just before terminated_indices for a mid-Period 2 new hire (if count >= 8)
    new_hire_index = (count - terminated_count - 1) if count >= 8 else -1

    dept_managers: dict[str, str] = {}
    manager_user_by_emp: dict[str, str] = {}
    period1_base_salary: dict[str, int] = {}

    for idx in range(count):
        emp_id = f"EMP-{1001 + idx:04d}"
        if idx < len(NAME_POOL):
            full_name, slug, gender = NAME_POOL[idx]
        else:
            base_name, base_slug, gender = NAME_POOL[idx % len(NAME_POOL)]
            full_name = f"{base_name} {idx + 1}"
            slug = f"{base_slug}.{idx + 1}"
        email = f"{slug}@comphub.local"

        is_manager = idx in manager_indices
        is_terminated = idx in terminated_indices
        is_new_hire = idx == new_hire_index

        if is_manager:
            years_exp = round(rng.uniform(5.5, 10.5), 1)
            role = "manager"
        elif is_new_hire:
            years_exp = round(rng.uniform(0.3, 0.8), 1)
            role = "employee"
        else:
            b_low, b_high = bucket_ranges[idx % len(bucket_ranges)]
            years_exp = round(rng.uniform(b_low, b_high), 1)
            role = "employee"

        level = infer_level_from_experience(years_exp)

        # Pick title & department strictly aligned with career level & experience
        if is_manager:
            target_dept = DEPARTMENTS[idx % len(DEPARTMENTS)][1]
            title, job_family, seniority_level, department = _pick_title_for_level(
                title_specs, level, idx, years_exp=years_exp, is_manager=True, preferred_dept=target_dept
            )
            department = target_dept
        else:
            title, job_family, seniority_level, department = _pick_title_for_level(
                title_specs, level, idx, years_exp=years_exp, is_manager=False
            )

        # Hire & termination dates
        if is_new_hire:
            hire_date = date(p2_y, p2_m, 10)
            termination_date = None
            is_active = True
            sim_years_at_co = 0.1
        else:
            tenure_years = round(min(years_exp, rng.uniform(0.4, max(0.5, min(years_exp, 5.0)))), 1)
            hire_date = min(p1_start - timedelta(days=30), p1_start - timedelta(days=int(tenure_years * 365)))
            sim_years_at_co = round(min(years_exp, max(0.2, (p2_end - hire_date).days / 365.25)), 1)
            if is_terminated:
                termination_date = date(p2_y, p2_m, 15 if idx == count - 1 else 18)
                is_active = False
            else:
                termination_date = None
                is_active = True

        # Age strictly satisfies age >= years_exp + 20
        age = float(round(years_exp + rng.uniform(21.0, 26.0), 1))
        edu = rng.choice(edu_pool)
        if level in ("Senior", "Lead") and "Master's" in edu_pool and rng.random() < 0.45:
            edu = "Master's"
        elif level == "Fresher" and "Bachelor's" in edu_pool:
            edu = "Bachelor's"

        # Salary with deliberate variance for AI HR ranking
        if idx % 5 == 1:
            skew = "underpaid"
        elif idx % 5 == 3:
            skew = "overpaid"
        else:
            skew = "normal"
        current_salary = _pick_salary_vnd(level, rng, skew)

        # 4 active non-new-hire employees received a salary raise at start of Period 2
        got_raise = (not is_new_hire) and (not is_terminated) and (idx in {3, 6, 9, 12})
        if got_raise:
            old_salary = int(round((current_salary / 1.08) / 500_000) * 500_000)
            period1_base_salary[emp_id] = old_salary
        else:
            period1_base_salary[emp_id] = current_salary

        kpi_p2 = round(rng.uniform(72.0, 96.0), 1)
        soft_p2 = round(rng.uniform(3.4, 4.9), 1)
        certs = rng.randint(0, 2) if level in ("Fresher", "Junior") else rng.randint(1, 5)
        dependents = 0 if age < 27 else rng.choice([0, 1, 1, 2])

        emp = Employee(
            id=emp_id,
            full_name=full_name,
            email=email,
            title=title,
            department=department,
            level=level,
            role=role,
            is_active=is_active,
            manager_id=None,
            base_salary=current_salary,
            kpi_score=kpi_p2,
            soft_skill_score=soft_p2,
            years_experience=years_exp,
            certification_count=certs,
            hire_date=hire_date,
            termination_date=termination_date,
            dependents_count=dependents,
            age=age,
            gender=gender,
            education_level=edu,
            job_family=job_family,
            seniority_level=seniority_level,
            sim_avg_hours_per_week=round(rng.uniform(38.0, 48.0), 1),
            sim_projects_completed=float(rng.randint(1, 3) if level == "Fresher" else rng.randint(3, 14)),
            sim_years_at_company=min(sim_years_at_co, years_exp),
            sim_num_job_changes=0 if level == "Fresher" else rng.randint(0, 4),
            sim_employment_type="Full-time" if rng.random() < 0.88 else rng.choice(emp_type_pool),
            sim_work_mode=rng.choice(work_mode_pool),
            sim_absence_days_per_month=round(rng.uniform(0.0, 2.0), 1),
            sim_location_cost_level=rng.choice([2, 2, 3]),
            sim_company_size=rng.choice(comp_size_pool),
            sim_industry=rng.choice(industry_pool),
        )
        bundle.employees.append(emp)

        if is_manager:
            dept_managers[department] = emp_id

        # Linked User account (keep standard demo usernames `manager` and `employee` working!)
        user_id = f"USR-{1001 + idx:04d}"
        if is_terminated:
            user = User(
                id=user_id,
                username=f"former-{emp_id.lower()}",
                email=None,
                password_hash=password_hasher(secrets.token_urlsafe(32)),
                role="disabled",
                employee_id=emp_id,
            )
        elif idx == 0:
            user = User(
                id="USR-MGR-001",
                username="manager",
                email=email,
                password_hash=password_hasher(mgr_pwd),
                role="manager",
                employee_id=emp_id,
            )
        elif idx == 3:
            user = User(
                id="USR-EMP-001",
                username="employee",
                email=email,
                password_hash=password_hasher(emp_pwd),
                role="employee",
                employee_id=emp_id,
            )
        else:
            user = User(
                id=user_id,
                username=emp_id,
                email=email,
                password_hash=password_hasher(mgr_pwd if is_manager else emp_pwd),
                role=role,
                employee_id=emp_id,
            )
        bundle.users.append(user)
        if is_manager:
            manager_user_by_emp[emp_id] = user.id

        # Contract
        contract_type = "Indefinite" if level in ("Mid", "Senior", "Lead") else "Fixed-term"
        bundle.contracts.append(
            Contract(
                id=f"CON-{emp_id}",
                employee_id=emp_id,
                contract_type=contract_type,
                start_date=hire_date,
                end_date=termination_date if is_terminated else (hire_date + timedelta(days=365 * 2) if contract_type == "Fixed-term" else None),
                base_salary=float(current_salary),
                status="terminated" if is_terminated else "active",
            )
        )

        # Benefit enrollments (BEN-MEAL for all; BEN-HEALTH for ~80%; BEN-LEARNING for ~40%)
        enroll_status = "inactive" if is_terminated else "active"
        bundle.benefit_enrollments.append(
            BenefitEnrollment(
                id=f"ENR-{emp_id}-MEAL",
                employee_id=emp_id,
                benefit_id="BEN-MEAL",
                status=enroll_status,
                enrolled_on=hire_date,
            )
        )
        if idx % 5 != 4:
            bundle.benefit_enrollments.append(
                BenefitEnrollment(
                    id=f"ENR-{emp_id}-HEALTH",
                    employee_id=emp_id,
                    benefit_id="BEN-HEALTH",
                    status=enroll_status,
                    enrolled_on=hire_date,
                )
            )
        if level in ("Mid", "Senior", "Lead") and idx % 2 == 0:
            bundle.benefit_enrollments.append(
                BenefitEnrollment(
                    id=f"ENR-{emp_id}-LEARN",
                    employee_id=emp_id,
                    benefit_id="BEN-LEARNING",
                    status=enroll_status,
                    enrolled_on=hire_date,
                )
            )

        # Compensation history
        if got_raise:
            bundle.compensation_history.append(
                EmployeeCompensationHistory(
                    id=f"CH-{emp_id}-01",
                    employee_id=emp_id,
                    base_salary=period1_base_salary[emp_id],
                    effective_from=hire_date,
                    effective_to=p2_start - timedelta(days=1),
                    change_reason="Lương khởi điểm theo hợp đồng",
                    changed_by=hr_user.id,
                )
            )
            bundle.compensation_history.append(
                EmployeeCompensationHistory(
                    id=f"CH-{emp_id}-02",
                    employee_id=emp_id,
                    base_salary=current_salary,
                    effective_from=p2_start,
                    effective_to=None,
                    change_reason="Điều chỉnh lương định kỳ sau đánh giá hiệu suất kỳ trước",
                    changed_by=hr_user.id,
                )
            )
        else:
            bundle.compensation_history.append(
                EmployeeCompensationHistory(
                    id=f"CH-{emp_id}-01",
                    employee_id=emp_id,
                    base_salary=current_salary,
                    effective_from=hire_date,
                    effective_to=termination_date,
                    change_reason="Lương khởi điểm theo hợp đồng",
                    changed_by=hr_user.id,
                )
            )

        # Performance assessments across Period 1 and Period 2
        if hire_date <= p1_end:
            bundle.performance_assessments.append(
                EmployeePerformanceAssessment(
                    id=f"PA-{emp_id}-P1",
                    employee_id=emp_id,
                    assessed_on=p1_end,
                    kpi_score=round(max(60.0, min(100.0, kpi_p2 + rng.uniform(-6.0, 5.0))), 1),
                    soft_skill_score=round(max(2.5, min(5.0, soft_p2 + rng.uniform(-0.3, 0.2))), 1),
                    years_experience=max(0.0, round(years_exp - 0.1, 1)),
                    certification_count=certs,
                    notes=f"Đánh giá hiệu suất định kỳ {period_1.name}.",
                    assessed_by=hr_user.id,
                )
            )
        bundle.performance_assessments.append(
            EmployeePerformanceAssessment(
                id=f"PA-{emp_id}-P2",
                employee_id=emp_id,
                assessed_on=termination_date or p2_end,
                kpi_score=kpi_p2,
                soft_skill_score=soft_p2,
                years_experience=years_exp,
                certification_count=certs,
                notes=f"Đánh giá hiệu suất định kỳ {period_2.name}.",
                assessed_by=hr_user.id,
            )
        )

    # Wire manager_id for all non-manager employees
    default_manager_id = bundle.employees[0].id
    for emp in bundle.employees:
        if emp.role != "manager":
            emp.manager_id = dept_managers.get(emp.department, default_manager_id)

    # Generate Leaves, Overtime, Attendance, and PaySlips strictly synchronized across both periods
    leave_seq = 1
    ot_seq = 1
    att_seq = 1

    for period_idx, period in enumerate((period_1, period_2), start=1):
        standard_days = max(1, count_business_days(period.start_date, period.end_date))
        period_workdays = _working_days_in_range(period.start_date, period.end_date)
        period_saturdays = _saturdays_in_range(period.start_date, period.end_date)

        for emp_idx, emp in enumerate(bundle.employees):
            # Check employment overlap with this period
            if emp.hire_date and emp.hire_date > period.end_date:
                continue
            if emp.termination_date and emp.termination_date < period.start_date:
                continue

            active_start = max(period.start_date, emp.hire_date) if emp.hire_date else period.start_date
            active_end = min(period.end_date, emp.termination_date) if emp.termination_date else period.end_date
            emp_workdays = [d for d in period_workdays if active_start <= d <= active_end]
            emp_saturdays = [d for d in period_saturdays if active_start <= d <= active_end]
            if not emp_workdays:
                continue

            reviewer_user_id = manager_user_by_emp.get(emp.manager_id or "", hr_user.id)

            # --- 1. Leave requests ---
            approved_leave_dates: set[date] = set()
            emp_unpaid_requests: list[LeaveRequest] = []
            # Roughly 65% of employees take a leave request in a given period
            if (emp_idx + period_idx) % 3 != 0 and len(emp_workdays) >= 6:
                leave_type = ["annual", "unpaid", "sick", "personal"][(emp_idx + period_idx) % 4]
                duration = 2 if (leave_type in ("annual", "unpaid") and len(emp_workdays) >= 10) else 1
                start_offset = rng.randint(2, max(2, len(emp_workdays) - duration - 2))
                lv_start = emp_workdays[start_offset]
                lv_end = emp_workdays[min(len(emp_workdays) - 1, start_offset + duration - 1)]

                if period.status == "approved":
                    lv_status = "approved" if rng.random() < 0.85 else "rejected"
                else:
                    lv_status = "approved" if rng.random() < 0.75 else rng.choice(["pending", "rejected"])

                lv_req = LeaveRequest(
                    id=f"LV-{period.id}-{leave_seq:03d}",
                    employee_id=emp.id,
                    leave_type=leave_type,
                    start_date=lv_start,
                    end_date=lv_end,
                    reason=rng.choice(LEAVE_REASONS[leave_type]),
                    status=lv_status,
                    reviewer_id=reviewer_user_id if lv_status != "pending" else None,
                )
                leave_seq += 1
                bundle.leave_requests.append(lv_req)
                if lv_status == "approved":
                    cursor = lv_start
                    while cursor <= lv_end:
                        approved_leave_dates.add(cursor)
                        cursor += timedelta(days=1)
                    if leave_type == "unpaid":
                        emp_unpaid_requests.append(lv_req)

            # --- 2. Overtime requests ---
            approved_ot_by_date: dict[date, OvertimeRequest] = {}
            emp_approved_ot: list[OvertimeRequest] = []
            available_weekdays = [d for d in emp_workdays if d not in approved_leave_dates]

            # ~70% of employees have 1-2 OT entries per period
            if (emp_idx + period_idx) % 4 != 0 and len(available_weekdays) >= 4:
                ot_count = 2 if emp_idx % 3 == 0 else 1
                chosen_days = rng.sample(available_weekdays, k=min(ot_count, len(available_weekdays)))
                # Occasionally add a Saturday 2.0x OT slot
                if emp_saturdays and emp_idx % 4 == 1:
                    chosen_days[0] = rng.choice(emp_saturdays)

                for ot_day in chosen_days:
                    is_weekend = ot_day.weekday() >= 5
                    ot_start = time(9, 0) if is_weekend else time(18, 0)
                    ot_end = time(13, 0) if is_weekend else rng.choice([time(20, 0), time(20, 30), time(21, 0)])
                    if period.status == "approved":
                        ot_status = "approved" if rng.random() < 0.85 else "rejected"
                    else:
                        ot_status = "approved" if rng.random() < 0.78 else rng.choice(["pending", "rejected"])

                    ot_req = OvertimeRequest(
                        id=f"OT-{period.id}-{ot_seq:03d}",
                        employee_id=emp.id,
                        work_date=ot_day,
                        start_time=ot_start,
                        end_time=ot_end,
                        reason=rng.choice(OT_REASONS),
                        status=ot_status,
                        reviewer_id=reviewer_user_id if ot_status != "pending" else None,
                        decided_at=(
                            datetime.combine(ot_day, time(17, 0), tzinfo=VN_TZ)
                            if ot_status != "pending"
                            else None
                        ),
                    )
                    ot_seq += 1
                    bundle.overtime_requests.append(ot_req)
                    if ot_status == "approved":
                        emp_approved_ot.append(ot_req)
                        if not is_weekend:
                            approved_ot_by_date[ot_day] = ot_req

            # --- 3. Daily Attendance records (strictly excluding approved leave days) ---
            for day in emp_workdays:
                if day in approved_leave_dates:
                    continue
                is_late = rng.random() < 0.10
                in_hour, in_min = (9, rng.randint(5, 32)) if is_late else (8, rng.randint(5, 48))
                if day in approved_ot_by_date:
                    ot_end = approved_ot_by_date[day].end_time
                    out_hour, out_min = ot_end.hour, min(59, ot_end.minute + rng.randint(0, 10))
                else:
                    out_hour, out_min = 17, rng.randint(30, 58)
                    if rng.random() < 0.25:
                        out_hour, out_min = 18, rng.randint(0, 20)

                bundle.attendance_records.append(
                    AttendanceRecord(
                        id=f"ATT-{period.id}-{att_seq:05d}",
                        employee_id=emp.id,
                        attendance_date=day,
                        check_in=datetime.combine(day, time(in_hour, in_min), tzinfo=VN_TZ),
                        check_out=datetime.combine(day, time(out_hour, out_min), tzinfo=VN_TZ),
                        status="late" if is_late else "present",
                    )
                )
                att_seq += 1

            # --- 4. PaySlip (computed with exact statutory payroll_calculator) ---
            period_base = period1_base_salary[emp.id] if period_idx == 1 else emp.base_salary
            active_business_days = len(emp_workdays)
            unpaid_days = sum(
                count_overlap_business_days(active_start, active_end, req.start_date, req.end_date)
                for req in emp_unpaid_requests
            )
            actual_days = max(0, active_business_days - unpaid_days)
            prorated_base = round(period_base * (actual_days / standard_days))

            hourly_rate = period_base / (standard_days * 8.0)
            ot_hours_total = 0.0
            ot_pay_total = 0.0
            ot_exempt_total = 0.0
            for req in emp_approved_ot:
                hours = max(
                    0.0,
                    (datetime.combine(req.work_date, req.end_time) - datetime.combine(req.work_date, req.start_time)).total_seconds()
                    / 3600.0,
                )
                mult = 2.0 if req.work_date.weekday() >= 5 else 1.5
                ot_hours_total += hours
                ot_pay_total += hours * hourly_rate * mult
                ot_exempt_total += hours * hourly_rate * (mult - 1.0)

            meal_allowance = 730_000
            extra_allowance = 500_000 if emp.role == "manager" else 0
            total_allowances = meal_allowance + extra_allowance
            bonus = 1_500_000 if emp.kpi_score >= 90 else (800_000 if emp.kpi_score >= 84 else 0)

            # Period 1: everyone working in Period 1 was active at the end of Period 1!
            active_snapshot = True if period_idx == 1 else bool(emp.is_active)

            slip = PaySlip(
                id=f"PS-{period.id}-{emp.id}",
                employee_id=emp.id,
                pay_period_id=period.id,
                base_salary=prorated_base,
                allowances=total_allowances,
                bonus=bonus,
                overtime_pay=round(ot_pay_total),
                other_deductions=0,
                status=period.status,
                issue_date=period.end_date,
                standard_working_days=float(standard_days),
                actual_working_days=float(actual_days),
                unpaid_leave_days=float(unpaid_days),
                overtime_hours=round(ot_hours_total, 2),
                employee_name_snapshot=emp.full_name,
                department_snapshot=emp.department,
                title_snapshot=emp.title,
                level_snapshot=emp.level,
                employee_active_snapshot=active_snapshot,
            )
            recalculate_slip(
                slip,
                dependents_count=emp.dependents_count,
                meal_allowance_exempt=MEAL_ALLOWANCE_EXEMPT_CAP,
                overtime_exempt=round(ot_exempt_total),
                insurance_base=prorated_base,
            )
            bundle.pay_slips.append(slip)

    # Payroll adjustment proposals for Period 2 (3 pending, 1 approved, 1 rejected)
    proposal_candidates = [emp for emp in bundle.employees if emp.is_active][:5]
    proposal_specs = [
        ("pending", 11.5, "Hiệu suất KPI cao liên tiếp 2 kỳ; lương hiện tại thấp hơn dải thị trường."),
        ("pending", 8.0, "Đảm nhận thêm vai trò hướng dẫn nhân sự mới và dẫn dắt dự án trọng điểm."),
        ("pending", 6.5, "Hoàn thành vượt mức mục tiêu giao hàng và đạt chứng chỉ chuyên môn mới."),
        ("approved", 7.5, "Điều chỉnh theo khung năng lực bậc mới đã được ban giám đốc phê duyệt."),
        ("rejected", 5.0, "Đề xuất tạm hoãn sang đợt đánh giá quý sau do ngân sách phòng ban."),
    ]
    for p_idx, (emp, (p_status, pct, reason)) in enumerate(zip(proposal_candidates, proposal_specs), start=1):
        delta_amt = int(round(emp.base_salary * (pct / 100.0) / 100_000) * 100_000)
        bundle.payroll_proposals.append(
            PayrollProposal(
                id=f"PROP-{period_2.id}-{p_idx:03d}",
                employee_id=emp.id,
                pay_period_id=period_2.id,
                current_salary=emp.base_salary,
                proposed_salary=emp.base_salary + delta_amt,
                proposed_change_percent=pct,
                proposed_change_amount=delta_amt,
                reason=reason,
                status=p_status,
                reviewer_id=hr_user.id if p_status != "pending" else None,
                decided_at=datetime.combine(p2_end, time(16, 0), tzinfo=VN_TZ) if p_status != "pending" else None,
                decision_note="Đã ghi nhận quyết định phê duyệt." if p_status != "pending" else None,
            )
        )

    return bundle


def export_employees_csv(employees: list[Employee], output_path: Path) -> None:
    fieldnames = [
        "full_name", "email", "title", "department", "level", "role", "base_salary", "dependents_count",
        "hire_date", "age", "gender", "education_level", "years_experience", "kpi_score", "soft_skill_score",
        "certification_count", "sim_avg_hours_per_week", "sim_projects_completed", "sim_years_at_company",
        "sim_num_job_changes", "sim_employment_type", "sim_work_mode", "sim_absence_days_per_month",
        "sim_location_cost_level", "sim_company_size", "sim_industry",
    ]
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        for emp in employees:
            writer.writerow({
                "full_name": emp.full_name,
                "email": emp.email or "",
                "title": emp.title,
                "department": emp.department,
                "level": emp.level,
                "role": emp.role,
                "base_salary": emp.base_salary,
                "dependents_count": emp.dependents_count,
                "hire_date": emp.hire_date.isoformat() if emp.hire_date else "",
                "age": emp.age or "",
                "gender": emp.gender or "",
                "education_level": emp.education_level or "",
                "years_experience": emp.years_experience if emp.years_experience is not None else "",
                "kpi_score": emp.kpi_score,
                "soft_skill_score": emp.soft_skill_score,
                "certification_count": emp.certification_count if emp.certification_count is not None else "",
                "sim_avg_hours_per_week": emp.sim_avg_hours_per_week or 40.0,
                "sim_projects_completed": emp.sim_projects_completed or 3.0,
                "sim_years_at_company": emp.sim_years_at_company if emp.sim_years_at_company is not None else 0.0,
                "sim_num_job_changes": emp.sim_num_job_changes if emp.sim_num_job_changes is not None else 1,
                "sim_employment_type": emp.sim_employment_type or "Full-time",
                "sim_work_mode": emp.sim_work_mode or "Hybrid",
                "sim_absence_days_per_month": emp.sim_absence_days_per_month if emp.sim_absence_days_per_month is not None else 0.5,
                "sim_location_cost_level": emp.sim_location_cost_level or 2,
                "sim_company_size": emp.sim_company_size or "51-500",
                "sim_industry": emp.sim_industry or "Technology",
            })


async def _fetch_ml_metadata(retries: int = 5, delay_seconds: float = 1.5) -> dict[str, Any] | None:
    url = f"{settings.ml_service_url.rstrip('/')}/metadata"
    for attempt in range(1, retries + 1):
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                res = await client.get(url)
                if res.status_code == 200:
                    data = res.json()
                    if data.get("model_loaded"):
                        print(f"Synced categories & job titles from live ML Service ({url}).")
                        return data
        except Exception:
            pass
        if attempt < retries:
            await asyncio.sleep(delay_seconds)
    print(f"Warning: ML Service ({url}) not ready after {retries} attempts; using fallback categories.")
    return None


async def seed_database(
    *,
    count: int = 20,
    seed: int = 42,
    terminated_count: int = 2,
    reset: bool = False,
    dry_run: bool = False,
    export_csv_path: Path | None = None,
) -> SeedBundle:
    ml_meta = await _fetch_ml_metadata()
    bundle = build_company_dataset(
        count=count,
        seed=seed,
        terminated_count=terminated_count,
        ml_metadata=ml_meta,
    )

    if export_csv_path is not None:
        export_employees_csv(bundle.employees, export_csv_path)
        print(f"Exported {len(bundle.employees)} employees to {export_csv_path}")

    if dry_run:
        print("DRY RUN — no database changes written.")
        for table, qty in bundle.summary().items():
            print(f"  {table:32s}: {qty}")
        return bundle

    from app.core.database import SessionLocal, engine
    from app.models.base import Base

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with SessionLocal() as db:
        if reset:
            # Clear dependent tables in FK-safe order
            for model in (
                PayrollProposal,
                AIPrediction,
                PaySlip,
                PayPeriod,
                AttendanceRecord,
                OvertimeRequest,
                LeaveRequest,
                BenefitEnrollment,
                BenefitOffering,
                Contract,
                EmployeeCompensationHistory,
                EmployeePerformanceAssessment,
                User,
                Employee,
                Department,
            ):
                await db.execute(delete(model))
            await db.flush()
        else:
            existing_emp = await db.scalar(select(Employee.id).where(Employee.id == bundle.employees[0].id))
            if existing_emp:
                raise SystemExit(
                    f"Database already contains '{existing_emp}'. Pass --reset to recreate the full 20-employee dataset cleanly."
                )

        # Insert in FK-safe order
        db.add_all(bundle.departments)
        db.add_all(bundle.benefit_offerings)
        db.add_all(bundle.employees)
        await db.flush()

        db.add_all(bundle.users)
        db.add_all(bundle.pay_periods)
        await db.flush()

        db.add_all(bundle.contracts)
        db.add_all(bundle.benefit_enrollments)
        db.add_all(bundle.compensation_history)
        db.add_all(bundle.performance_assessments)
        db.add_all(bundle.leave_requests)
        db.add_all(bundle.overtime_requests)
        db.add_all(bundle.attendance_records)
        db.add_all(bundle.pay_slips)
        db.add_all(bundle.payroll_proposals)

        await db.commit()

    print("Successfully seeded 20-employee 2-period database:")
    for table, qty in bundle.summary().items():
        print(f"  {table:32s}: {qty}")
    print("\nDemo accounts ready:")
    print(f"  HR Admin : hr / {settings.demo_admin_password}")
    print(f"  Manager  : manager / {settings.demo_manager_password}")
    print(f"  Employee : employee / {settings.demo_employee_password}")
    return bundle


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed a realistic 20-employee 2-period HR/Payroll database.")
    parser.add_argument("--count", type=int, default=20, help="Number of employees to generate (default: 20)")
    parser.add_argument("--seed", type=int, default=42, help="Random seed for reproducible data (default: 42)")
    parser.add_argument("--terminated", type=int, default=2, help="Employees terminated mid-Period 2 (default: 2)")
    parser.add_argument("--reset", action="store_true", help="Clear existing HR/payroll tables before seeding")
    parser.add_argument("--dry-run", action="store_true", help="Build and summarize dataset without touching the DB")
    parser.add_argument("--export-csv", type=Path, default=None, help="Optionally write generated employees to CSV")
    args = parser.parse_args()

    asyncio.run(
        seed_database(
            count=args.count,
            seed=args.seed,
            terminated_count=args.terminated,
            reset=args.reset,
            dry_run=args.dry_run,
            export_csv_path=args.export_csv,
        )
    )


if __name__ == "__main__":
    main()
