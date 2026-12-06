from datetime import date

from sqlalchemy import BigInteger, Boolean, Date, Float, Integer, String, true
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Employee(Base):
    __tablename__ = "employees"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    full_name: Mapped[str] = mapped_column(String(160), nullable=False)
    email: Mapped[str | None] = mapped_column(String(255), unique=True, index=True, nullable=True)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    department: Mapped[str] = mapped_column(String(120), nullable=False)
    level: Mapped[str] = mapped_column(String(40), nullable=False, default="Mid")
    role: Mapped[str] = mapped_column(String(30), nullable=False, default="employee")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=true())
    manager_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    base_salary: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    kpi_score: Mapped[float] = mapped_column(Float, nullable=False, default=80)
    soft_skill_score: Mapped[float] = mapped_column(Float, nullable=False, default=4)
    years_experience: Mapped[float | None] = mapped_column(Float, nullable=True)
    certification_count: Mapped[int | None] = mapped_column(Integer, nullable=True)

    # Employment lifecycle & statutory payroll fields
    hire_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    termination_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    dependents_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")

    # 19-feature ML training schema fields (aligned with ml_service/preprocessing.py)
    age: Mapped[float | None] = mapped_column(Float, nullable=True)
    gender: Mapped[str | None] = mapped_column(String(40), nullable=True)
    education_level: Mapped[str | None] = mapped_column(String(80), nullable=True)
    job_family: Mapped[str | None] = mapped_column(String(120), nullable=True)
    seniority_level: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sim_avg_hours_per_week: Mapped[float | None] = mapped_column(Float, nullable=True, default=40.0)
    sim_projects_completed: Mapped[float | None] = mapped_column(Float, nullable=True, default=3.0)
    sim_years_at_company: Mapped[float | None] = mapped_column(Float, nullable=True)
    sim_num_job_changes: Mapped[int | None] = mapped_column(Integer, nullable=True, default=1)
    sim_employment_type: Mapped[str | None] = mapped_column(String(80), nullable=True, default="Full-time")
    sim_work_mode: Mapped[str | None] = mapped_column(String(80), nullable=True, default="Hybrid")
    sim_absence_days_per_month: Mapped[float | None] = mapped_column(Float, nullable=True, default=0.5)
    sim_location_cost_level: Mapped[int | None] = mapped_column(Integer, nullable=True, default=2)
    sim_company_size: Mapped[str | None] = mapped_column(String(80), nullable=True, default="51-500")
    sim_industry: Mapped[str | None] = mapped_column(String(120), nullable=True, default="Technology")
