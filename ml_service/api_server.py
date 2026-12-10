"""FastAPI inference, explainability, batch prediction, and retrain microservice."""
from __future__ import annotations

import csv
import math
import os
import shutil
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
import shap
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field, model_validator

from predict_salary import SalaryPredictor
from preprocessing import (
    CATEGORICAL_FEATURES,
    EDUCATION_ORDINAL,
    MODEL_FEATURES,
    NUMERIC_FEATURES,
    validate_model_input_values,
)
from run_pipeline import SalaryModelTrainer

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

TRAINING_COLUMNS: List[str] = [*MODEL_FEATURES, "Salary"]


def _resolve_model_path(raw_path: Optional[str] = None) -> Path:
    configured = raw_path or os.getenv("MODEL_PATH", "model_registry/best_salary_model.pkl")
    path = Path(configured)
    if not path.is_absolute():
        path = PROJECT_ROOT / path
    return path


def _resolve_data_path(raw_path: Optional[str] = None) -> Path:
    configured = raw_path or os.getenv("DATA_PATH", "archive/Salary_Data.csv")
    path = Path(configured)
    if not path.is_absolute():
        path = PROJECT_ROOT / path
    return path


def _resolve_prediction_log_path() -> Path:
    configured = os.getenv("PREDICTION_LOG_PATH", "output/predictions_ml_log.csv")
    path = Path(configured)
    if not path.is_absolute():
        path = PROJECT_ROOT / path
    return path


class PredictRequest(BaseModel):
    age: float = Field(ge=18, le=100)
    gender: str = Field(min_length=1, max_length=80)
    education_level: str = Field(min_length=1, max_length=80)
    job_title: str = Field(min_length=1, max_length=160)
    years_of_experience: float = Field(ge=0, le=80)
    education_ordinal: Optional[int] = Field(default=None, ge=0, le=3)
    career_start_age: Optional[float] = Field(default=None, ge=18, le=100)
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

    @model_validator(mode="after")
    def validate_min_working_age(self) -> "PredictRequest":
        if (self.age - self.years_of_experience) < 18:
            raise ValueError("Career start age (age - years_of_experience) must be at least 18.")
        return self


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
    annual_median_vnd: int = 0
    raw_median_usd: float = 0.0
    usd_to_vnd_rate: float = 26000.0
    market_factor: float = 0.20
    change_percent: float
    currency: str
    salary_period: str
    model_version: str
    explanation_method: str
    contributions: List[ContributionItem]
    resolved_features: Dict[str, Any]
    disclaimer: str


class BatchPredictItem(BaseModel):
    employee_id: str
    payload: PredictRequest


class BatchPredictRequest(BaseModel):
    items: List[BatchPredictItem] = Field(min_length=1, max_length=1000)


class BatchPredictResultItem(BaseModel):
    employee_id: str
    prediction: PredictResponse


class BatchPredictErrorItem(BaseModel):
    employee_id: str
    detail: str


class BatchPredictResponse(BaseModel):
    results: List[BatchPredictResultItem]
    errors: List[BatchPredictErrorItem]


class FeatureImportanceItem(BaseModel):
    rank: int
    field: str
    feature: str
    importance: float
    weight_percent: float


class ModelReportResponse(BaseModel):
    model_loaded: bool
    model_type: Optional[str] = None
    metrics: Dict[str, float] = Field(default_factory=dict)
    training_rows: Optional[int] = None
    usd_to_vnd_rate: float = 26000.0
    market_factor: float = 0.20
    train_salary_period: str = "year"
    currency: str = "VND"
    salary_period: str = "month"
    importance_method: str = "unavailable"
    feature_importances: List[FeatureImportanceItem] = Field(default_factory=list)
    message: Optional[str] = None


class MetadataResponse(BaseModel):
    model_loaded: bool
    model_path: str
    model_type: Optional[str] = None
    metrics: Dict[str, float] = Field(default_factory=dict)
    training_rows: Optional[int] = None
    usd_to_vnd_rate: float = 26000.0
    market_factor: float = 0.20
    train_salary_period: str = "year"
    currency: str = "VND"
    salary_period: str = "month"
    features: List[str] = Field(default_factory=lambda: list(MODEL_FEATURES))
    numeric_features: List[str] = Field(default_factory=lambda: list(NUMERIC_FEATURES))
    categorical_features: List[str] = Field(default_factory=lambda: list(CATEGORICAL_FEATURES))
    job_titles: List[str] = Field(default_factory=list)
    title_to_family: Dict[str, str] = Field(default_factory=dict)
    title_to_seniority: Dict[str, int] = Field(default_factory=dict)
    categories: Dict[str, List[str]] = Field(default_factory=dict)
    field_labels: Dict[str, str] = Field(default_factory=lambda: dict(FIELD_LABELS))
    message: Optional[str] = None


class AppendTrainingDataRequest(BaseModel):
    rows: List[Dict[str, Any]] = Field(min_length=1, max_length=2000)
    trigger_retrain: bool = True


class AppendTrainingDataResponse(BaseModel):
    rows_submitted: int
    rows_added: int
    total_training_rows: int
    retrain_started: bool
    message: str


class RetrainStatusResponse(BaseModel):
    running: bool
    last_started_at: Optional[str] = None
    last_finished_at: Optional[str] = None
    last_error: Optional[str] = None
    last_metrics: Dict[str, float] = Field(default_factory=dict)


class ModelManager:
    """Thread-safe loader, inference/SHAP wrapper, CSV logger, and retrain coordinator."""

    def __init__(self, model_path: Optional[Path] = None, data_path: Optional[Path] = None) -> None:
        self._lock = threading.RLock()
        self.model_path: Path = model_path or _resolve_model_path()
        self.data_path: Path = data_path or _resolve_data_path()
        self.predictor: Optional[SalaryPredictor] = None
        self.explainer: Any = None
        self.explainer_kind: str = "unavailable"
        self.load_error: Optional[str] = None
        self.metadata_cache: Dict[str, Any] = {}
        self.retrain_state: Dict[str, Any] = {
            "running": False,
            "last_started_at": None,
            "last_finished_at": None,
            "last_error": None,
            "last_metrics": {},
        }
        self.reload()

    @property
    def usd_to_vnd_rate(self) -> float:
        try:
            rate = float(os.getenv("ML_USD_TO_VND_RATE", "26000"))
            return rate if rate > 0 else 26000.0
        except ValueError:
            return 26000.0

    @property
    def market_factor(self) -> float:
        try:
            factor = float(os.getenv("ML_MARKET_FACTOR", "0.20"))
            return factor if factor > 0 else 0.20
        except ValueError:
            return 0.20

    @property
    def train_salary_period(self) -> str:
        raw = os.getenv("ML_TRAIN_SALARY_PERIOD", "year").strip().lower()
        return "month" if raw == "month" else "year"

    @property
    def currency(self) -> str:
        return os.getenv("ML_SALARY_CURRENCY", "VND").strip() or "VND"

    @property
    def salary_period(self) -> str:
        return os.getenv("ML_SALARY_PERIOD", "month").strip() or "month"

    @property
    def is_loaded(self) -> bool:
        return self.predictor is not None

    def _convert_raw_usd_to_display(self, raw_usd: float) -> tuple[float, int]:
        """Convert raw USD prediction (from Salary_Data.csv) to localized VND/month + annual VND."""
        effective_rate = self.usd_to_vnd_rate * self.market_factor
        train_period = self.train_salary_period
        display_currency = self.currency.upper()
        display_period = self.salary_period.lower()

        annual_usd = raw_usd * 12.0 if train_period == "month" else raw_usd
        annual_vnd = round(annual_usd * effective_rate)

        if display_currency == "VND":
            if display_period == "year":
                return float(annual_vnd), annual_vnd
            return annual_usd * effective_rate / 12.0, annual_vnd

        # Non-VND display fallback (e.g. USD)
        if train_period == "year" and display_period == "month":
            return raw_usd / 12.0, annual_vnd
        if train_period == "month" and display_period == "year":
            return raw_usd * 12.0, annual_vnd
        return raw_usd, annual_vnd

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

        feature_names = preprocessor.get_feature_names_out()
        importance_method, global_importance = self._resolve_global_importance(predictor, regressor, feature_names)

        self.metadata_cache = {
            "categories": categories,
            "job_titles": known_titles,
            "title_to_family": title_to_family,
            "title_to_seniority": title_to_seniority,
            "feature_names": feature_names,
            "importance_method": importance_method,
            "global_importance": global_importance,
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

    @staticmethod
    def _resolve_global_importance(
        predictor: SalaryPredictor,
        regressor: Any,
        feature_names: Any,
    ) -> tuple[str, List[FeatureImportanceItem]]:
        stored = predictor.artifact.get("global_feature_importance")
        if isinstance(stored, list) and stored:
            method = str(predictor.artifact.get("importance_method", "Mean |SHAP| on holdout"))
            items = [
                FeatureImportanceItem(
                    rank=int(item.get("rank", idx)),
                    field=str(item["field"]),
                    feature=FIELD_LABELS.get(str(item["field"]), str(item["field"])),
                    importance=float(item["importance"]),
                    weight_percent=float(item["weight_percent"]),
                )
                for idx, item in enumerate(stored, start=1)
            ]
            return method, items

        # Fallback for legacy .pkl artifacts without precomputed SHAP summary
        per_col = None
        method = "unavailable"
        if hasattr(regressor, "feature_importances_"):
            per_col = np.asarray(regressor.feature_importances_, dtype=float).ravel()
            method = "Model feature_importances_ (grouped)"
        elif hasattr(regressor, "coef_"):
            per_col = np.abs(np.asarray(regressor.coef_, dtype=float).ravel())
            method = "Model |coef_| weights (grouped)"

        if per_col is None or len(per_col) != len(feature_names):
            return "unavailable", []

        numeric_set = set(NUMERIC_FEATURES)
        grouped: List[tuple[str, float]] = []
        for field in MODEL_FEATURES:
            if field in numeric_set:
                matches = [i for i, n in enumerate(feature_names) if n == f"num__{field}"]
            else:
                matches = [i for i, n in enumerate(feature_names) if n.startswith(f"cat__{field}_")]
            score = float(np.sum(per_col[matches])) if matches else 0.0
            grouped.append((field, score))

        total = sum(score for _, score in grouped) or 1.0
        grouped.sort(key=lambda pair: pair[1], reverse=True)
        return method, [
            FeatureImportanceItem(
                rank=idx,
                field=field,
                feature=FIELD_LABELS.get(field, field),
                importance=round(score, 6),
                weight_percent=round(score / total * 100.0, 2),
            )
            for idx, (field, score) in enumerate(grouped, start=1)
        ]

    def get_metadata(self) -> MetadataResponse:
        with self._lock:
            if not self.is_loaded or self.predictor is None:
                return MetadataResponse(
                    model_loaded=False,
                    model_path=str(self.model_path),
                    usd_to_vnd_rate=self.usd_to_vnd_rate,
                    market_factor=self.market_factor,
                    train_salary_period=self.train_salary_period,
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
                usd_to_vnd_rate=self.usd_to_vnd_rate,
                market_factor=self.market_factor,
                train_salary_period=self.train_salary_period,
                currency=self.currency,
                salary_period=self.salary_period,
                job_titles=self.metadata_cache.get("job_titles", []),
                title_to_family=self.metadata_cache.get("title_to_family", {}),
                title_to_seniority=self.metadata_cache.get("title_to_seniority", {}),
                categories=self.metadata_cache.get("categories", {}),
                message="Model loaded and ready for inference.",
            )

    def get_model_report(self) -> ModelReportResponse:
        with self._lock:
            if not self.is_loaded or self.predictor is None:
                return ModelReportResponse(
                    model_loaded=False,
                    usd_to_vnd_rate=self.usd_to_vnd_rate,
                    market_factor=self.market_factor,
                    train_salary_period=self.train_salary_period,
                    currency=self.currency,
                    salary_period=self.salary_period,
                    message=self.load_error,
                )
            artifact = self.predictor.artifact
            metrics = {k: float(v) for k, v in artifact.get("metrics", {}).items()}
            return ModelReportResponse(
                model_loaded=True,
                model_type=str(artifact.get("model_type", "unknown")),
                metrics=metrics,
                training_rows=int(artifact.get("training_rows", 0)) or None,
                usd_to_vnd_rate=self.usd_to_vnd_rate,
                market_factor=self.market_factor,
                train_salary_period=self.train_salary_period,
                currency=self.currency,
                salary_period=self.salary_period,
                importance_method=self.metadata_cache.get("importance_method", "unavailable"),
                feature_importances=self.metadata_cache.get("global_importance", []),
                message="Global feature importance report ready.",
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

        # Prefer model's learned title -> family/seniority mapping when known to satisfy schema consistency
        if title_clean in title_to_family:
            job_family = title_to_family[title_clean]
        elif payload.job_family:
            job_family = payload.job_family.strip()
        else:
            fallback_families = categories.get("Job_Family", [])
            if fallback_families:
                job_family = fallback_families[0]
            else:
                raise ValueError("Job_Family is required when Job Title is not mapped in the model.")

        if title_clean in title_to_seniority:
            seniority_level = title_to_seniority[title_clean]
        elif payload.seniority_level is not None:
            seniority_level = payload.seniority_level
        else:
            seniority_level = 2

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

    def _log_prediction_csv(self, record: Dict[str, Any], raw_usd: float, display_salary: int) -> None:
        """Append each new prediction to output/predictions_ml_log.csv for ML audit without mutating Salary_Data.csv."""
        try:
            log_path = _resolve_prediction_log_path()
            log_path.parent.mkdir(parents=True, exist_ok=True)
            file_exists = log_path.is_file() and log_path.stat().st_size > 0
            fieldnames = [*MODEL_FEATURES, "Predicted_Salary_USD", "Predicted_Salary_Display", "Predicted_At"]
            row = {col: record.get(col) for col in MODEL_FEATURES}
            row["Predicted_Salary_USD"] = round(raw_usd, 2)
            row["Predicted_Salary_Display"] = display_salary
            row["Predicted_At"] = datetime.now(timezone.utc).isoformat()
            with log_path.open("a", encoding="utf-8", newline="") as handle:
                writer = csv.DictWriter(handle, fieldnames=fieldnames)
                if not file_exists:
                    writer.writeheader()
                writer.writerow(row)
        except OSError:
            pass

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
                raw_median_usd = max(0.0, float(self.predictor.predict_single(record)))
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from exc

            df = pd.DataFrame([record])
            try:
                method, contributions = self._compute_single_shap(df)
            except Exception:
                method, contributions = "Prediction ready; SHAP calculation failed", []

            display_median, annual_vnd = self._convert_raw_usd_to_display(raw_median_usd)
            display_median = max(0.0, display_median)

            artifact = self.predictor.artifact
            model_type = str(artifact.get("model_type", "ml_pipeline"))
            change_pct = 0.0
            if payload.current_salary and payload.current_salary > 0:
                change_pct = round((display_median / payload.current_salary - 1.0) * 100.0, 2)

            self._log_prediction_csv(record, raw_median_usd, round(display_median))

            return PredictResponse(
                min_salary=round(display_median * 0.9),
                median_salary=round(display_median),
                max_salary=round(display_median * 1.1),
                annual_median_vnd=annual_vnd,
                raw_median_usd=round(raw_median_usd, 2),
                usd_to_vnd_rate=self.usd_to_vnd_rate,
                market_factor=self.market_factor,
                change_percent=change_pct,
                currency=self.currency,
                salary_period=self.salary_period,
                model_version=f"ml_branch_{model_type}",
                explanation_method=method,
                contributions=contributions,
                resolved_features=record,
                disclaimer=(
                    f"Kết quả quy đổi từ mô hình USD/{'năm' if self.train_salary_period == 'year' else 'tháng'} "
                    f"sang {self.currency}/{self.salary_period} (tỷ giá {int(self.usd_to_vnd_rate):,} ₫/USD · "
                    f"hệ số mặt bằng VN {self.market_factor:g}). Chỉ mang tính tham khảo và cần con người phê duyệt."
                ),
            )

    def predict_batch(self, request: BatchPredictRequest) -> BatchPredictResponse:
        results: List[BatchPredictResultItem] = []
        errors: List[BatchPredictErrorItem] = []
        for item in request.items:
            try:
                prediction = self.predict(item.payload)
                results.append(BatchPredictResultItem(employee_id=item.employee_id, prediction=prediction))
            except HTTPException as exc:
                errors.append(BatchPredictErrorItem(employee_id=item.employee_id, detail=str(exc.detail)))
            except Exception as exc:
                errors.append(BatchPredictErrorItem(employee_id=item.employee_id, detail=str(exc)))
        return BatchPredictResponse(results=results, errors=errors)

    def append_training_data_and_retrain(self, request: AppendTrainingDataRequest) -> AppendTrainingDataResponse:
        with self._lock:
            new_df = pd.DataFrame(request.rows)
            missing_cols = [c for c in TRAINING_COLUMNS if c not in new_df.columns]
            if missing_cols:
                raise HTTPException(status_code=422, detail=f"Missing required training columns: {missing_cols}")
            new_df = new_df[TRAINING_COLUMNS].copy()
            try:
                validate_model_input_values(new_df[MODEL_FEATURES])
                salary_num = pd.to_numeric(new_df["Salary"], errors="coerce")
                if not np.isfinite(salary_num).all() or (salary_num <= 0).any():
                    raise ValueError("Salary must contain finite positive numeric values.")
                new_df["Salary"] = salary_num
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from exc

            data_path = self.data_path
            data_path.parent.mkdir(parents=True, exist_ok=True)
            if data_path.is_file() and data_path.stat().st_size > 0:
                existing_df = pd.read_csv(data_path)
                backup_path = data_path.with_suffix(".csv.bak")
                shutil.copy2(data_path, backup_path)
                before_count = len(existing_df)
                combined = pd.concat([existing_df, new_df], ignore_index=True).drop_duplicates()
            else:
                before_count = 0
                combined = new_df.drop_duplicates()

            combined.to_csv(data_path, index=False)
            rows_added = max(0, len(combined) - before_count)

            retrain_started = False
            if request.trigger_retrain and not self.retrain_state["running"]:
                self.retrain_state["running"] = True
                self.retrain_state["last_started_at"] = datetime.now(timezone.utc).isoformat()
                self.retrain_state["last_error"] = None
                thread = threading.Thread(target=self._run_retrain_background, daemon=True)
                thread.start()
                retrain_started = True

            return AppendTrainingDataResponse(
                rows_submitted=len(new_df),
                rows_added=rows_added,
                total_training_rows=len(combined),
                retrain_started=retrain_started,
                message=(
                    f"Đã cập nhật Salary_Data.csv (+{rows_added} dòng mới, tổng {len(combined)} dòng)."
                    + (" Đã khởi chạy huấn luyện lại mô hình ở nền." if retrain_started else "")
                ),
            )

    def _run_retrain_background(self) -> None:
        try:
            trainer = SalaryModelTrainer(
                data_path=self.data_path,
                model_output_path=self.model_path,
                model_type=os.getenv("MODEL_TYPE", "auto"),
                test_size=float(os.getenv("TEST_SIZE", "0.2")),
                random_state=int(os.getenv("RANDOM_STATE", "42")),
                rare_threshold=int(os.getenv("RARE_THRESHOLD", "20")),
            )
            metrics = trainer.train()
            self.reload(self.model_path)
            with self._lock:
                self.retrain_state["last_metrics"] = {k: float(v) for k, v in metrics.items()}
                self.retrain_state["last_error"] = None
        except Exception as exc:
            with self._lock:
                self.retrain_state["last_error"] = str(exc)
        finally:
            with self._lock:
                self.retrain_state["running"] = False
                self.retrain_state["last_finished_at"] = datetime.now(timezone.utc).isoformat()

    def get_retrain_status(self) -> RetrainStatusResponse:
        with self._lock:
            return RetrainStatusResponse(**self.retrain_state)


model_manager = ModelManager()
app = FastAPI(
    title="AI CompHub ML Inference Service",
    version="2.1.0",
    description="Dedicated ML microservice running the 19-feature salary pipeline.",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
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


@app.get("/model-report", response_model=ModelReportResponse)
def model_report() -> ModelReportResponse:
    return model_manager.get_model_report()


@app.post("/predict", response_model=PredictResponse)
def predict(payload: PredictRequest) -> PredictResponse:
    return model_manager.predict(payload)


@app.post("/predict-batch", response_model=BatchPredictResponse)
def predict_batch(payload: BatchPredictRequest) -> BatchPredictResponse:
    return model_manager.predict_batch(payload)


@app.post("/training-data/append-and-retrain", response_model=AppendTrainingDataResponse)
def append_training_data_and_retrain(payload: AppendTrainingDataRequest) -> AppendTrainingDataResponse:
    return model_manager.append_training_data_and_retrain(payload)


@app.get("/retrain/status", response_model=RetrainStatusResponse)
def retrain_status() -> RetrainStatusResponse:
    return model_manager.get_retrain_status()


@app.post("/reload", response_model=MetadataResponse)
def reload_model() -> MetadataResponse:
    return model_manager.reload()
