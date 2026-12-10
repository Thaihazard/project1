from datetime import date
from typing import Literal

from pydantic import Field, field_validator, model_validator

from app.core.departments import DepartmentLiteral
from app.schemas.common import APIModel


def _validate_email(value: str) -> str:
    email = value.strip().lower()
    if len(email) > 255 or email.count("@") != 1 or any(char.isspace() for char in email):
        raise ValueError("A valid email address is required")
    local, domain = email.split("@")
    if not local or "." not in domain or domain.startswith(".") or domain.endswith("."):
        raise ValueError("A valid email address is required")
    return email


class DepartmentSummaryOut(APIModel):
    id: str
    name: str
    manager_id: str | None = None
    manager_name: str | None = None
    employee_count: int = 0


class EmployeeOut(APIModel):
    id: str
    full_name: str
    email: str | None = None
    title: str
    department: str
    level: str
    role: str
    is_active: bool = True
    manager_id: str | None = None
    base_salary: int
    kpi_score: float
    soft_skill_score: float | None = None
    years_experience: float | None = None
    certification_count: int | None = None
    hire_date: date | None = None
    termination_date: date | None = None
    dependents_count: int = 0
    age: float | None = None
    gender: str | None = None
    education_level: str | None = None
    job_family: str | None = None
    seniority_level: int | None = None
    sim_avg_hours_per_week: float | None = None
    sim_projects_completed: float | None = None
    sim_years_at_company: float | None = None
    sim_num_job_changes: int | None = None
    sim_employment_type: str | None = None
    sim_work_mode: str | None = None
    sim_absence_days_per_month: float | None = None
    sim_location_cost_level: int | None = None
    sim_company_size: str | None = None
    sim_industry: str | None = None


class EmployeeEmailUpdate(APIModel):
    email: str


class EmployeeSalaryUpdate(APIModel):
    base_salary: int = Field(ge=0, le=1_000_000_000)


class EmployeeCreate(APIModel):
    full_name: str = Field(min_length=2, max_length=160)
    email: str = Field(min_length=3, max_length=255)
    title: str = Field(min_length=2, max_length=160)
    department: DepartmentLiteral
    level: str | None = Field(default=None, max_length=40)
    role: Literal["employee", "manager"] = "employee"
    manager_id: str | None = Field(default=None, max_length=40)
    base_salary: int = Field(ge=0, le=1_000_000_000)
    kpi_score: float = Field(default=80, ge=0, le=150)
    soft_skill_score: float = Field(default=4, ge=0, le=5)
    years_experience: float | None = Field(default=None, ge=0, le=60)
    certification_count: int | None = Field(default=None, ge=0, le=100)
    hire_date: date | None = None
    dependents_count: int = Field(default=0, ge=0, le=20)
    age: float | None = Field(default=None, ge=18, le=100)
    gender: str | None = Field(default="Male", max_length=40)
    education_level: str | None = Field(default="Bachelor's", max_length=80)
    job_family: str | None = Field(default=None, max_length=120)
    seniority_level: int | None = Field(default=None, ge=1, le=5)
    sim_avg_hours_per_week: float | None = Field(default=40.0, ge=0, le=168)
    sim_projects_completed: float | None = Field(default=3.0, ge=0, le=500)
    sim_years_at_company: float | None = Field(default=None, ge=0, le=60)
    sim_num_job_changes: int | None = Field(default=1, ge=0, le=50)
    sim_employment_type: str | None = Field(default="Full-time", max_length=80)
    sim_work_mode: str | None = Field(default="Hybrid", max_length=80)
    sim_absence_days_per_month: float | None = Field(default=0.5, ge=0, le=31)
    sim_location_cost_level: int | None = Field(default=2, ge=1, le=3)
    sim_company_size: str | None = Field(default="51-500", max_length=80)
    sim_industry: str | None = Field(default="Technology", max_length=120)
    initial_password: str | None = Field(default=None, min_length=12, max_length=128)

    @field_validator("initial_password", mode="before")
    @classmethod
    def validate_initial_password(cls, value: str | None) -> str | None:
        if value is not None and not str(value).strip():
            return None
        return value

    @field_validator(
        "full_name", "title", "department", "level", "gender", "education_level",
        "job_family", "sim_employment_type", "sim_work_mode", "sim_company_size", "sim_industry",
        mode="before",
    )
    @classmethod
    def strip_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned if cleaned else None

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return _validate_email(value)

    @model_validator(mode="after")
    def validate_ml_consistency(self) -> "EmployeeCreate":
        if self.age is not None and self.years_experience is not None and (self.age - self.years_experience) < 18:
            raise ValueError("Tuổi bắt đầu đi làm (tuổi - số năm kinh nghiệm) phải từ 18 tuổi trở lên")
        if (
            self.sim_years_at_company is not None
            and self.years_experience is not None
            and self.sim_years_at_company > self.years_experience
        ):
            raise ValueError("sim_years_at_company cannot exceed years_experience")
        return self


class EmployeeUpdate(APIModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=160)
    email: str | None = Field(default=None, min_length=3, max_length=255)
    title: str | None = Field(default=None, min_length=2, max_length=160)
    department: DepartmentLiteral | None = None
    level: str | None = Field(default=None, max_length=40)
    role: Literal["employee", "manager"] | None = None
    manager_id: str | None = Field(default=None, max_length=40)
    base_salary: int | None = Field(default=None, ge=0, le=1_000_000_000)
    kpi_score: float | None = Field(default=None, ge=0, le=150)
    soft_skill_score: float | None = Field(default=None, ge=0, le=5)
    years_experience: float | None = Field(default=None, ge=0, le=60)
    certification_count: int | None = Field(default=None, ge=0, le=100)
    hire_date: date | None = None
    termination_date: date | None = None
    dependents_count: int | None = Field(default=None, ge=0, le=20)
    age: float | None = Field(default=None, ge=18, le=100)
    gender: str | None = Field(default=None, max_length=40)
    education_level: str | None = Field(default=None, max_length=80)
    job_family: str | None = Field(default=None, max_length=120)
    seniority_level: int | None = Field(default=None, ge=1, le=5)
    sim_avg_hours_per_week: float | None = Field(default=None, ge=0, le=168)
    sim_projects_completed: float | None = Field(default=None, ge=0, le=500)
    sim_years_at_company: float | None = Field(default=None, ge=0, le=60)
    sim_num_job_changes: int | None = Field(default=None, ge=0, le=50)
    sim_employment_type: str | None = Field(default=None, max_length=80)
    sim_work_mode: str | None = Field(default=None, max_length=80)
    sim_absence_days_per_month: float | None = Field(default=None, ge=0, le=31)
    sim_location_cost_level: int | None = Field(default=None, ge=1, le=3)
    sim_company_size: str | None = Field(default=None, max_length=80)
    sim_industry: str | None = Field(default=None, max_length=120)

    @field_validator(
        "full_name", "title", "department", "level", "gender", "education_level",
        "job_family", "sim_employment_type", "sim_work_mode", "sim_company_size", "sim_industry",
        mode="before",
    )
    @classmethod
    def strip_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned if cleaned else None

    @field_validator("email")
    @classmethod
    def normalize_optional_email(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _validate_email(value)


class EmployeeImportResult(APIModel):
    created_count: int
    employees: list[EmployeeOut]


class EmployeeAssessmentCreate(APIModel):
    kpi_score: float | None = Field(default=None, ge=0, le=150)
    soft_skill_score: float | None = Field(default=None, ge=0, le=5)
    years_experience: float | None = Field(default=None, ge=0, le=60)
    certification_count: int | None = Field(default=None, ge=0, le=100)
    notes: str | None = Field(default=None, max_length=2000)
