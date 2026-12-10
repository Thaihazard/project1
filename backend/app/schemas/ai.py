from datetime import datetime
from typing import Any

from pydantic import Field, model_validator

from app.schemas.common import APIModel


class AIPredictInput(APIModel):
    age: float = Field(ge=18, le=100)
    gender: str = Field(min_length=1, max_length=80)
    education_level: str = Field(min_length=1, max_length=80)
    job_title: str = Field(min_length=1, max_length=160)
    years_of_experience: float = Field(ge=0, le=80)
    education_ordinal: int | None = Field(default=None, ge=0, le=3)
    career_start_age: float | None = Field(default=None, ge=18, le=100)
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
    employee_id: str | None = Field(default=None, max_length=40)

    @model_validator(mode="after")
    def validate_min_working_age(self) -> "AIPredictInput":
        if (self.age - self.years_of_experience) < 18:
            raise ValueError("Tuổi bắt đầu đi làm (Tuổi - Số năm kinh nghiệm) phải từ 18 tuổi trở lên")
        if self.sim_years_at_company > self.years_of_experience:
            raise ValueError("Thâm niên tại công ty không được lớn hơn tổng số năm kinh nghiệm")
        return self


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
    annual_median_vnd: int = 0
    raw_median_usd: float = 0.0
    usd_to_vnd_rate: float = 26000.0
    market_factor: float = 0.20
    change_percent: float
    currency: str = "VND"
    salary_period: str = "month"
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
    usd_to_vnd_rate: float = 26000.0
    market_factor: float = 0.20
    train_salary_period: str = "year"
    currency: str = "VND"
    salary_period: str = "month"
    job_titles: list[str] = Field(default_factory=list)
    title_to_family: dict[str, str] = Field(default_factory=dict)
    title_to_seniority: dict[str, int] = Field(default_factory=dict)
    titles_by_department: dict[str, list[str]] = Field(default_factory=dict)
    categories: dict[str, list[str]] = Field(default_factory=dict)
    field_labels: dict[str, str] = Field(default_factory=dict)
    message: str | None = None


class FeatureImportanceOut(APIModel):
    rank: int
    field: str
    feature: str
    importance: float
    weight_percent: float


class AIModelReportOut(APIModel):
    service_available: bool
    model_loaded: bool
    model_type: str | None = None
    metrics: dict[str, float] = Field(default_factory=dict)
    training_rows: int | None = None
    usd_to_vnd_rate: float = 26000.0
    market_factor: float = 0.20
    train_salary_period: str = "year"
    currency: str = "VND"
    salary_period: str = "month"
    importance_method: str = "unavailable"
    feature_importances: list[FeatureImportanceOut] = Field(default_factory=list)
    message: str | None = None


class EmployeeVarianceOut(APIModel):
    prediction_id: str
    employee_id: str
    employee_name: str
    department: str
    title: str
    level: str
    current_salary: int
    predicted_min: int
    predicted_median: int
    predicted_max: int
    change_amount: int
    change_percent: float
    flag: str
    top_factors: list[FeatureContribution] = Field(default_factory=list)
    model_version: str
    predicted_at: datetime


class HRInsightsOut(APIModel):
    total_active_employees: int
    predicted_employees: int
    current_monthly_payroll: int
    projected_monthly_payroll: int
    payroll_delta: int
    underpaid_count: int
    in_range_count: int
    overpaid_count: int
    top_changes: list[EmployeeVarianceOut] = Field(default_factory=list)
    last_run_at: datetime | None = None


class CompanyPredictResultOut(APIModel):
    predicted_count: int
    failed_count: int
    errors: list[dict[str, str]] = Field(default_factory=list)
    insights: HRInsightsOut


class TeamMemberInsightOut(APIModel):
    employee_id: str
    employee_name: str
    department: str
    title: str
    level: str
    kpi_score: float
    soft_skill_score: float | None = None
    years_experience: float | None = None
    kpi_history: list[float] = Field(default_factory=list)
    current_salary: int
    predicted_min: int | None = None
    predicted_median: int | None = None
    predicted_max: int | None = None
    change_amount: int | None = None
    change_percent: float | None = None
    flag: str = "Chưa có AI"
    has_pending_proposal: bool = False
    top_factors: list[FeatureContribution] = Field(default_factory=list)


class TeamInsightsOut(APIModel):
    manager_id: str
    manager_name: str
    department: str
    team_size: int
    average_kpi: float
    pending_proposals_count: int
    pending_leave_count: int
    pending_overtime_count: int
    underpaid_count: int
    in_range_count: int
    overpaid_count: int
    members: list[TeamMemberInsightOut] = Field(default_factory=list)


class TeamPredictResultOut(APIModel):
    total_team_members: int
    predicted_count: int
    failed_count: int
    errors: list[dict[str, str]] = Field(default_factory=list)
    insights: TeamInsightsOut


class EmployeeSinglePredictOut(APIModel):
    employee_id: str
    employee_name: str
    department: str
    title: str
    current_salary: int
    flag: str
    prediction: AIPredictOutput


class RetrainStatusOut(APIModel):
    service_available: bool = True
    running: bool = False
    last_started_at: str | None = None
    last_finished_at: str | None = None
    last_error: str | None = None
    last_metrics: dict[str, float] = Field(default_factory=dict)
