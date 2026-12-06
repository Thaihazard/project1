"""Employee level inference and ML feature payload helpers."""
from __future__ import annotations

from datetime import date
from typing import Any

from app.models.employee import Employee


LEVEL_OPTIONS = ("Fresher", "Junior", "Mid", "Senior", "Lead")


def infer_level_from_experience(years_experience: float | None) -> str:
    """Auto-infer career level from years of experience.

    Rules:
    - < 1 year  -> Fresher
    - 1 .. <2   -> Junior
    - 2 .. <3   -> Mid
    - 3 .. <5   -> Senior
    - >= 5      -> Lead
    """
    if years_experience is None:
        return "Fresher"
    if years_experience < 1.0:
        return "Fresher"
    if years_experience < 2.0:
        return "Junior"
    if years_experience < 3.0:
        return "Mid"
    if years_experience < 5.0:
        return "Senior"
    return "Lead"


def resolve_employee_level(years_experience: float | None, requested_level: str | None) -> str:
    """Return HR-provided level override when given; otherwise infer from years_experience."""
    cleaned = (requested_level or "").strip()
    if cleaned and cleaned.lower() != "auto":
        return cleaned
    return infer_level_from_experience(years_experience)


def compute_years_at_company(employee: Employee, reference_date: date | None = None) -> float:
    """Return stored sim_years_at_company or derive from hire_date, clamped to years_experience."""
    exp = float(employee.years_experience) if employee.years_experience is not None else 0.0
    if employee.sim_years_at_company is not None:
        return round(min(max(0.0, float(employee.sim_years_at_company)), exp), 2)
    if employee.hire_date is not None:
        ref = reference_date or date.today()
        tenure = max(0.0, (ref - employee.hire_date).days / 365.25)
        return round(min(tenure, exp), 2)
    return round(min(1.0, exp), 2)


def employee_to_ml_predict_body(
    employee: Employee,
    current_salary_vnd: float | None = None,
    *,
    reference_date: date | None = None,
) -> dict[str, Any]:
    """Build a valid PredictRequest JSON dict (snake_case) for ml_service from an Employee record."""
    exp = float(employee.years_experience) if employee.years_experience is not None else 1.0
    exp = max(0.0, min(80.0, exp))
    age = float(employee.age) if employee.age is not None else max(22.0, exp + 22.0)
    if age - exp < 18.0:
        age = exp + 18.0
    age = min(100.0, max(18.0, age))
    years_at_company = compute_years_at_company(employee, reference_date=reference_date)
    salary = current_salary_vnd if current_salary_vnd is not None else float(employee.base_salary or 0)

    payload: dict[str, Any] = {
        "age": round(age, 2),
        "gender": (employee.gender or "Male").strip() or "Male",
        "education_level": (employee.education_level or "Bachelor's").strip() or "Bachelor's",
        "job_title": employee.title.strip(),
        "years_of_experience": round(exp, 2),
        "career_start_age": round(max(0.0, age - exp), 4),
        "sim_avg_hours_per_week": float(employee.sim_avg_hours_per_week if employee.sim_avg_hours_per_week is not None else 40.0),
        "sim_projects_completed": float(employee.sim_projects_completed if employee.sim_projects_completed is not None else 3.0),
        "sim_years_at_company": years_at_company,
        "sim_num_job_changes": int(employee.sim_num_job_changes if employee.sim_num_job_changes is not None else 1),
        "sim_employment_type": (employee.sim_employment_type or "Full-time").strip() or "Full-time",
        "sim_work_mode": (employee.sim_work_mode or "Hybrid").strip() or "Hybrid",
        "sim_absence_days_per_month": float(employee.sim_absence_days_per_month if employee.sim_absence_days_per_month is not None else 0.5),
        "sim_location_cost_level": int(employee.sim_location_cost_level if employee.sim_location_cost_level is not None else 2),
        "sim_company_size": (employee.sim_company_size or "51-500").strip() or "51-500",
        "sim_industry": (employee.sim_industry or "Technology").strip() or "Technology",
    }
    if employee.job_family:
        payload["job_family"] = employee.job_family.strip()
    if employee.seniority_level is not None:
        payload["seniority_level"] = int(employee.seniority_level)
    if salary > 0:
        payload["current_salary"] = salary
    return payload
