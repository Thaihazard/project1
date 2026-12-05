"""FastAPI inference and metadata microservice wrapping the ML branch salary pipeline."""
from __future__ import annotations

import math
import os
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
import shap
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from predict_salary import SalaryPredictor
from preprocessing import (
    CATEGORICAL_FEATURES,
    EDUCATION_ORDINAL,
    MODEL_FEATURES,
    NUMERIC_FEATURES,
)

PROJECT_ROOT = Path(__file__).resolve().parent
load_dotenv(PROJECT_ROOT / ".env")

FIELD_LABELS: Dict[str, str] = {
    "Age": "Tuổi",
    "Gender": "Giới tính",
    "Education Level": "Trình độ học vấn",
    "Job Title": "Chức danh",
    "Years of Experience": "Số năm kinh nghiệm",
    "Education_Ordinal": "Bậc học (mã hóa)",
    "Career_Start_Age": "Tuổi bắt đầu đi làm",
    "Seniority_Level": "Cấp bậc",
    "Job_Family": "Nhóm nghề",
    "sim_avg_hours_per_week": "Giờ làm việc / tuần",
    "sim_projects_completed": "Số dự án hoàn thành",
    "sim_years_at_company": "Số năm tại công ty",
    "sim_num_job_changes": "Số lần đổi việc",
    "sim_employment_type": "Hình thức tuyển dụng",
    "sim_work_mode": "Hình thức làm việc",
    "sim_absence_days_per_month": "Số ngày vắng mặt / tháng",
    "sim_location_cost_level": "Mức chi phí địa phương",
    "sim_company_size": "Quy mô công ty",
    "sim_industry": "Ngành nghề",
}


def _resolve_model_path(raw_path: Optional[str] = None) -> Path:
    configured = raw_path or os.getenv("MODEL_PATH", "model_registry/best_salary_model.pkl")
    path = Path(configured)
    if not path.is_absolute():
        path = PROJECT_ROOT / path
    return path


class PredictRequest(BaseModel):
    age: float = Field(gt=0, le=100)
    gender: str = Field(min_length=1, max_length=80)
    education_level: str = Field(min_length=1, max_length=80)
    job_title: str = Field(min_length=1, max_length=160)
    years_of_experience: float = Field(ge=0, le=80)
    education_ordinal: Optional[int] = Field(default=None, ge=0, le=3)
    career_start_age: Optional[float] = Field(default=None, ge=0, le=100)
    seniority_level: Optional[int] = Field(default=None, ge=1, le=5)
    job_family: Optional[str] = Field(default=None, max_length=120)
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
    current_salary: Optional[float] = Field(default=None, gt=0)


class ContributionItem(BaseModel):
    field: str
    feature: str
    impact: float
    percent_impact: float
    explanation: str


class PredictResponse(BaseModel):
    min_salary: int
    median_salary: int
    max_salary: int
    change_percent: float
    currency: str
    salary_period: str
    model_version: str
    explanation_method: str
    contributions: List[ContributionItem]
    resolved_features: Dict[str, Any]
    disclaimer: str


class MetadataResponse(BaseModel):
    model_loaded: bool
    model_path: str
    model_type: Optional[str] = None
    metrics: Dict[str, float] = Field(default_factory=dict)
    training_rows: Optional[int] = None
    currency: str = ""
    salary_period: str = ""
    features: List[str] = Field(default_factory=lambda: list(MODEL_FEATURES))
    numeric_features: List[str] = Field(default_factory=lambda: list(NUMERIC_FEATURES))
    categorical_features: List[str] = Field(default_factory=lambda: list(CATEGORICAL_FEATURES))
    job_titles: List[str] = Field(default_factory=list)
    title_to_family: Dict[str, str] = Field(default_factory=dict)
    title_to_seniority: Dict[str, int] = Field(default_factory=dict)
    categories: Dict[str, List[str]] = Field(default_factory=dict)
    field_labels: Dict[str, str] = Field(default_factory=lambda: dict(FIELD_LABELS))
    message: Optional[str] = None


class ModelManager:
    """Thread-safe loader and inference/SHAP wrapper for the ML branch artifact."""

    def __init__(self, model_path: Optional[Path] = None) -> None:
        self._lock = threading.RLock()
        self.model_path: Path = model_path or _resolve_model_path()
        self.predictor: Optional[SalaryPredictor] = None
        self.explainer: Any = None
        self.explainer_kind: str = "unavailable"
        self.load_error: Optional[str] = None
        self.metadata_cache: Dict[str, Any] = {}
        self.reload()

    @property
    def currency(self) -> str:
        return os.getenv("ML_SALARY_CURRENCY", "").strip()

    @property
    def salary_period(self) -> str:
        return os.getenv("ML_SALARY_PERIOD", "").strip()

    @property
    def is_loaded(self) -> bool:
        return self.predictor is not None

    def reload(self, model_path: Optional[Path] = None) -> MetadataResponse:
        with self._lock:
            if model_path is not None:
                self.model_path = model_path
            else:
                self.model_path = _resolve_model_path()

            self.predictor = None
            self.explainer = None
            self.explainer_kind = "unavailable"
            self.load_error = None
            self.metadata_cache = {}

            if not self.model_path.is_file():
                self.load_error = (
                    f"Model artifact not found at {self.model_path}. "
                    "Place Salary_Data.csv into ml_service/archive/ and run `python run_pipeline.py`."
                )
                return self.get_metadata()

            try:
                predictor = SalaryPredictor(model_path=str(self.model_path))
                self.predictor = predictor
                self._init_explainer_and_metadata(predictor)
            except Exception as exc:
                self.predictor = None
                self.load_error = f"Failed to load model artifact: {exc}"
            return self.get_metadata()

    def _init_explainer_and_metadata(self, predictor: SalaryPredictor) -> None:
        pipeline = predictor.pipeline
        schema = pipeline.named_steps["schema"]
        cleaner = pipeline.named_steps["cleaner"]
        inner_pipeline = pipeline.named_steps["model"].regressor_
        preprocessor = inner_pipeline.named_steps["preprocessor"]
        regressor = inner_pipeline.named_steps["regressor"]
        encoder = preprocessor.named_transformers_["cat"].named_steps["encoder"]

        categories: Dict[str, List[str]] = {}
        for column, cats in zip(CATEGORICAL_FEATURES, encoder.categories_):
            categories[column] = [str(item) for item in cats]

        title_to_family = {str(k): str(v) for k, v in getattr(schema, "title_to_family_", {}).items()}
        title_to_seniority = {
            str(k): int(round(float(v))) for k, v in getattr(schema, "title_to_seniority_", {}).items()
        }

        known_titles = sorted(str(t) for t in getattr(cleaner, "known_job_titles_", set()))
        if not known_titles:
            known_titles = list(categories.get("Job Title", []))

        self.metadata_cache = {
            "categories": categories,
            "job_titles": known_titles,
            "title_to_family": title_to_family,
            "title_to_seniority": title_to_seniority,
            "feature_names": preprocessor.get_feature_names_out(),
        }

        class_name = regressor.__class__.__name__
        if any(token in class_name for token in ("Forest", "Tree", "XGB", "Cat")):
            try:
                self.explainer = shap.TreeExplainer(regressor)
                self.explainer_kind = "tree_shap"
            except Exception:
                self.explainer = None
                self.explainer_kind = "unavailable"
        elif any(token in class_name for token in ("Linear", "Ridge")):
            self.explainer = regressor
            self.explainer_kind = "linear_coef"
        else:
            self.explainer = None
            self.explainer_kind = "unavailable"

    def get_metadata(self) -> MetadataResponse:
        with self._lock:
            if not self.is_loaded or self.predictor is None:
                return MetadataResponse(
                    model_loaded=False,
                    model_path=str(self.model_path),
                    currency=self.currency,
                    salary_period=self.salary_period,
                    message=self.load_error,
                )

            artifact = self.predictor.artifact
            metrics = {k: float(v) for k, v in artifact.get("metrics", {}).items()}
            return MetadataResponse(
                model_loaded=True,
                model_path=str(self.model_path),
                model_type=str(artifact.get("model_type", "unknown")),
                metrics=metrics,
                training_rows=int(artifact.get("training_rows", 0)) or None,
                currency=self.currency,
                salary_period=self.salary_period,
                job_titles=self.metadata_cache.get("job_titles", []),
                title_to_family=self.metadata_cache.get("title_to_family", {}),
                title_to_seniority=self.metadata_cache.get("title_to_seniority", {}),
                categories=self.metadata_cache.get("categories", {}),
                message="Model loaded and ready for inference.",
            )

    def _build_record(self, payload: PredictRequest) -> Dict[str, Any]:
        edu_key = payload.education_level.strip().casefold()
        if payload.education_ordinal is not None:
            edu_ordinal = payload.education_ordinal
        elif edu_key in EDUCATION_ORDINAL:
            edu_ordinal = EDUCATION_ORDINAL[edu_key]
        else:
            raise ValueError(f"Unsupported Education Level: {payload.education_level!r}")

        career_start_age = (
            payload.career_start_age
            if payload.career_start_age is not None
            else round(payload.age - payload.years_of_experience, 4)
        )

        title_clean = payload.job_title.strip()
        title_to_family = self.metadata_cache.get("title_to_family", {})
        title_to_seniority = self.metadata_cache.get("title_to_seniority", {})
        categories = self.metadata_cache.get("categories", {})

        job_family = payload.job_family.strip() if payload.job_family else title_to_family.get(title_clean)
        if not job_family:
            fallback_families = categories.get("Job_Family", [])
            if fallback_families:
                job_family = fallback_families[0]
            else:
                raise ValueError("Job_Family is required when Job Title is not mapped in the model.")

        seniority_level = payload.seniority_level
        if seniority_level is None:
            seniority_level = title_to_seniority.get(title_clean, 2)

        return {
            "Age": payload.age,
            "Gender": payload.gender.strip(),
            "Education Level": payload.education_level.strip(),
            "Job Title": title_clean,
            "Years of Experience": payload.years_of_experience,
            "Education_Ordinal": edu_ordinal,
            "Career_Start_Age": career_start_age,
            "Seniority_Level": seniority_level,
            "Job_Family": job_family,
            "sim_avg_hours_per_week": payload.sim_avg_hours_per_week,
            "sim_projects_completed": payload.sim_projects_completed,
            "sim_years_at_company": payload.sim_years_at_company,
            "sim_num_job_changes": payload.sim_num_job_changes,
            "sim_employment_type": payload.sim_employment_type.strip(),
            "sim_work_mode": payload.sim_work_mode.strip(),
            "sim_absence_days_per_month": payload.sim_absence_days_per_month,
            "sim_location_cost_level": payload.sim_location_cost_level,
            "sim_company_size": payload.sim_company_size.strip(),
            "sim_industry": payload.sim_industry.strip(),
        }

    def _compute_single_shap(self, df: pd.DataFrame) -> tuple[str, List[ContributionItem]]:
        if self.predictor is None or self.explainer is None:
            return "SHAP unavailable", []

        pipeline = self.predictor.pipeline
        X = pipeline.named_steps["schema"].transform(df)
        X = pipeline.named_steps["cleaner"].transform(X)
        preprocessor = pipeline.named_steps["model"].regressor_.named_steps["preprocessor"]
        X_transformed = preprocessor.transform(X)
        if hasattr(X_transformed, "toarray"):
            X_transformed = X_transformed.toarray()
        X_transformed = np.asarray(X_transformed, dtype=float)
        feature_names = self.metadata_cache.get("feature_names", preprocessor.get_feature_names_out())

        if self.explainer_kind == "tree_shap":
            raw_shap = self.explainer.shap_values(X_transformed)
            values = np.asarray(raw_shap, dtype=float)
            if values.ndim == 3:
                values = values[0, :, 0]
            elif values.ndim == 2:
                values = values[0]
            method = "SHAP (TreeExplainer on log1p(Salary))"
        elif self.explainer_kind == "linear_coef":
            coef = np.asarray(self.explainer.coef_, dtype=float).ravel()
            values = coef * X_transformed[0]
            method = "Linear model feature contributions (log1p(Salary))"
        else:
            return "SHAP unavailable", []

        items: List[ContributionItem] = []
        numeric_set = set(NUMERIC_FEATURES)
        for field in MODEL_FEATURES:
            if field in numeric_set:
                matches = [i for i, name in enumerate(feature_names) if name == f"num__{field}"]
            else:
                matches = [i for i, name in enumerate(feature_names) if name.startswith(f"cat__{field}_")]
            if not matches:
                continue
            log_val = float(np.sum(values[matches]))
            pct_val = float(math.expm1(log_val) * 100.0) if abs(log_val) < 10 else 0.0
            direction = "tăng" if log_val >= 0 else "giảm"
            items.append(
                ContributionItem(
                    field=field,
                    feature=FIELD_LABELS.get(field, field),
                    impact=round(log_val, 6),
                    percent_impact=round(pct_val, 2),
                    explanation=(
                        f"Đóng góp SHAP trên thang log1p(Salary): {log_val:+.4f} "
                        f"(ước lượng tác động {direction} ~{abs(pct_val):.1f}%)."
                    ),
                )
            )
        items.sort(key=lambda item: abs(item.impact), reverse=True)
        return method, items

    def predict(self, payload: PredictRequest) -> PredictResponse:
        with self._lock:
            if not self.is_loaded or self.predictor is None:
                raise HTTPException(
                    status_code=503,
                    detail=self.load_error
                    or "Model artifact not loaded. Place Salary_Data.csv in archive/ and run run_pipeline.py.",
                )

            try:
                record = self._build_record(payload)
                median = float(self.predictor.predict_single(record))
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from exc

            df = pd.DataFrame([record])
            try:
                method, contributions = self._compute_single_shap(df)
            except Exception:
                method, contributions = "Prediction ready; SHAP calculation failed", []

            median = max(0.0, median)
            artifact = self.predictor.artifact
            model_type = str(artifact.get("model_type", "ml_pipeline"))
            change_pct = 0.0
            if payload.current_salary and payload.current_salary > 0:
                change_pct = round((median / payload.current_salary - 1.0) * 100.0, 2)

            return PredictResponse(
                min_salary=round(median * 0.9),
                median_salary=round(median),
                max_salary=round(median * 1.1),
                change_percent=change_pct,
                currency=self.currency,
                salary_period=self.salary_period,
                model_version=f"ml_branch_{model_type}",
                explanation_method=method,
                contributions=contributions,
                resolved_features=record,
                disclaimer=(
                    "Kết quả dự đoán từ mô hình 19 đặc trưng của nhánh ML chỉ mang tính tham khảo "
                    "và cần con người phê duyệt trước mọi quyết định lương."
                ),
            )


model_manager = ModelManager()
app = FastAPI(
    title="AI CompHub ML Inference Service",
    version="2.0.0",
    description="Dedicated ML microservice running the 19-feature salary pipeline from the ML branch.",
)


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "model_loaded": model_manager.is_loaded,
        "model_path": str(model_manager.model_path),
        "message": model_manager.load_error if not model_manager.is_loaded else "ready",
    }


@app.get("/metadata", response_model=MetadataResponse)
def metadata() -> MetadataResponse:
    return model_manager.get_metadata()


@app.post("/predict", response_model=PredictResponse)
def predict(payload: PredictRequest) -> PredictResponse:
    return model_manager.predict(payload)


@app.post("/reload", response_model=MetadataResponse)
def reload_model() -> MetadataResponse:
    return model_manager.reload()
