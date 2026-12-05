from typing import Any

from pydantic import Field

from app.schemas.common import APIModel


class AIPredictInput(APIModel):
    age: float = Field(gt=0, le=100)
    gender: str = Field(min_length=1, max_length=80)
    education_level: str = Field(min_length=1, max_length=80)
    job_title: str = Field(min_length=1, max_length=160)
    years_of_experience: float = Field(ge=0, le=80)
    education_ordinal: int | None = Field(default=None, ge=0, le=3)
    career_start_age: float | None = Field(default=None, ge=0, le=100)
    seniority_level: int | None = Field(default=None, ge=1, le=5)
    job_family: str | None = Field(default=None, max_length=120)
    sim_avg_hours_per_week: float = Field(default=40.0, ge=0, le=168)
    sim_projects_completed: float = Field(default=3.0, ge=0, le=500)
    sim_years_at_company: float = Field(default=1.0, ge=0, le=80)
    sim_num_job_changes: int = Field(default=1, ge=0, le=50)
    sim_employment_type: str = Field(min_length=1, max_length=80)
    sim_work_mode: str = Field(min_length=1, max_length=80)
    sim_absence_days_per_month: float = Field(default=0.5, ge=0, le=31)
    sim_location_cost_level: int = Field(default=2, ge=1, le=3)
    sim_company_size: str = Field(min_length=1, max_length=80)
    sim_industry: str = Field(min_length=1, max_length=120)
    current_salary: float | None = Field(default=None, gt=0)


class FeatureContribution(APIModel):
    field: str
    feature: str
    impact: float
    percent_impact: float
    explanation: str


class AIPredictOutput(APIModel):
    min_salary: int
    median_salary: int
    max_salary: int
    change_percent: float
    currency: str = ""
    salary_period: str = ""
    model_version: str
    explanation_method: str
    contributions: list[FeatureContribution]
    resolved_features: dict[str, Any] = Field(default_factory=dict)
    disclaimer: str


class AIMetadataOutput(APIModel):
    service_available: bool
    model_loaded: bool
    model_type: str | None = None
    metrics: dict[str, float] = Field(default_factory=dict)
    training_rows: int | None = None
    currency: str = ""
    salary_period: str = ""
    job_titles: list[str] = Field(default_factory=list)
    title_to_family: dict[str, str] = Field(default_factory=dict)
    title_to_seniority: dict[str, int] = Field(default_factory=dict)
    categories: dict[str, list[str]] = Field(default_factory=dict)
    field_labels: dict[str, str] = Field(default_factory=dict)
    message: str | None = None


class BudgetSimulationInput(APIModel):
    kpi_weight: float = Field(ge=0, le=100)
    tenure_weight: float = Field(ge=0, le=100)
    current_budget: int = Field(gt=0)
