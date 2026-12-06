"""Train, evaluate, and package the selected salary model."""

import hashlib
import joblib
import os
import sys
import numpy as np
import pandas as pd
import shap
from pathlib import Path
from dotenv import load_dotenv
from sklearn.model_selection import train_test_split
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

from benchmark_salary_models import MODEL_NAMES, ModelBenchmarker, make_regressor
from preprocessing import (
    MODEL_FEATURES,
    NUMERIC_FEATURES,
    SalaryPipelineFactory,
    validate_model_input_values,
)

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

load_dotenv()

PROJECT_ROOT = Path(__file__).resolve().parent
DATA_PATH = Path(os.getenv("DATA_PATH", "archive/Salary_Data.csv"))
if not DATA_PATH.is_absolute():
    DATA_PATH = PROJECT_ROOT / DATA_PATH
MODEL_TYPE = os.getenv("MODEL_TYPE", "auto").lower()
RARE_THRESHOLD = int(os.getenv("RARE_THRESHOLD", 20))
TEST_SIZE = float(os.getenv("TEST_SIZE", 0.2))
RANDOM_STATE = int(os.getenv("RANDOM_STATE", 42))
_TRAIN_PERIOD = os.getenv("ML_TRAIN_SALARY_PERIOD", "year").strip().lower()
MIN_TRAIN_SALARY = float(os.getenv("MIN_TRAIN_SALARY", "1000" if _TRAIN_PERIOD == "month" else "15000"))


class SalaryModelTrainer:
    """Run the complete train/benchmark/evaluate/save workflow."""

    def __init__(
        self,
        data_path=None,
        model_output_path=None,
        model_type="random_forest",
        test_size=0.2,
        random_state=42,
        rare_threshold=20,
        n_splits=5,
        min_salary=None,
    ):
        self.data_path = Path(data_path) if data_path is not None else PROJECT_ROOT / "archive" / "Salary_Data.csv"
        if not self.data_path.is_absolute():
            self.data_path = PROJECT_ROOT / self.data_path

        self.model_output_path = (
            Path(model_output_path)
            if model_output_path is not None
            else PROJECT_ROOT / "model_registry" / "best_salary_model.pkl"
        )
        if not self.model_output_path.is_absolute():
            self.model_output_path = PROJECT_ROOT / self.model_output_path

        self.model_type = model_type.lower()
        self.test_size = test_size
        self.random_state = random_state
        self.rare_threshold = rare_threshold
        self.n_splits = n_splits
        self.min_salary = MIN_TRAIN_SALARY if min_salary is None else float(min_salary)

    def train(self) -> dict:
        """Select, fit, evaluate, and serialize one salary prediction pipeline."""
        if not self.data_path.exists():
            raise FileNotFoundError(f"Dataset not found: {self.data_path}")
        if self.model_type != "auto" and self.model_type not in MODEL_NAMES:
            raise ValueError(
                f"Unsupported model_type {self.model_type!r}; choose 'auto' or one of {MODEL_NAMES}."
            )

        df = pd.read_csv(self.data_path)
        raw_rows = len(df)
        df = df.drop_duplicates().dropna(subset=["Salary", *MODEL_FEATURES])
        validate_model_input_values(df)
        salary = pd.to_numeric(df["Salary"], errors="coerce")
        if not np.isfinite(salary).all() or (salary <= 0).any():
            raise ValueError("Salary must contain finite positive numeric values for log1p training.")
        df["Salary"] = salary
        if self.min_salary > 0:
            before_outlier = len(df)
            df = df[df["Salary"] >= self.min_salary].copy()
            dropped_outliers = before_outlier - len(df)
            if dropped_outliers > 0:
                print(f"Filtered {dropped_outliers} low-salary outlier row(s) with Salary < {self.min_salary:g}.")
        if len(df) < 10:
            raise ValueError(f"Too few valid rows ({len(df)}) remaining after filtering Salary < {self.min_salary:g}.")
        print(f"Using {len(df)} complete rows; removed {raw_rows - len(df)} duplicate/incomplete/outlier rows.")
        X = df.drop(columns=["Salary"])
        y = df["Salary"]
        X_train, X_test, y_train, y_test = train_test_split(
            X,
            y,
            test_size=self.test_size,
            random_state=self.random_state,
        )

        selected_model = self.model_type
        if selected_model == "auto":
            benchmarker = ModelBenchmarker(
                n_splits=self.n_splits,
                rare_threshold=self.rare_threshold,
                random_state=self.random_state,
            )
            cv_scores = benchmarker.benchmark(X_train, y_train)
            selected_model = cv_scores.loc[cv_scores["MAE"].idxmin(), "Model"]
            print("\nCross-validation results on training split:")
            print(cv_scores[["Model", "MAE", "MAE_std"]].to_string(index=False))
            print(f"Selected model: {selected_model} (lowest mean CV MAE)")

        evaluation_pipeline = SalaryPipelineFactory.create_pipeline(
            make_regressor(selected_model, self.random_state),
            rare_threshold=self.rare_threshold,
        )
        evaluation_pipeline.fit(X_train, y_train)
        predictions = evaluation_pipeline.predict(X_test)

        metrics = {
            "MAE": float(mean_absolute_error(y_test, predictions)),
            "RMSE": float(mean_squared_error(y_test, predictions) ** 0.5),
            "R2": float(r2_score(y_test, predictions)),
        }
        mean_salary = float(y_test.mean())
        mae_percent = metrics["MAE"] / mean_salary * 100

        print(f"Lương trung bình holdout: {mean_salary:.2f}")
        print(f"MAE chiếm {mae_percent:.2f}% lương trung bình")
        print("Đạt mục tiêu MAE < 15%:", mae_percent < 15)

        print(f"\nHoldout metrics for {selected_model}:")
        for metric, value in metrics.items():
            print(f"  {metric}: {value:.4f}")

        # Compute global feature importance grouped back to the 19 source fields
        importance_method, global_importance = self._compute_global_importance(evaluation_pipeline, X_test)

        # Keep holdout metrics tied to the evaluation model, then refit the deployable
        # artifact on every complete labeled row.
        pipeline = SalaryPipelineFactory.create_pipeline(
            make_regressor(selected_model, self.random_state),
            rare_threshold=self.rare_threshold,
        )
        pipeline.fit(X, y)

        self.model_output_path.parent.mkdir(parents=True, exist_ok=True)
        artifact = {
            "pipeline": pipeline,
            "evaluation_pipeline": evaluation_pipeline,
            "cleaner": pipeline.named_steps["cleaner"],
            "model_type": selected_model,
            "metrics": metrics,
            "features": list(MODEL_FEATURES),
            "training_rows": len(X),
            "evaluation_training_rows": len(X_train),
            "evaluation_rows": len(X_test),
            "evaluation_indices": X_test.index.tolist(),
            "evaluation_test_size": self.test_size,
            "evaluation_random_state": self.random_state,
            "evaluation_data_sha256": hashlib.sha256(self.data_path.read_bytes()).hexdigest(),
            "importance_method": importance_method,
            "global_feature_importance": global_importance,
        }
        joblib.dump(artifact, self.model_output_path)
        print(f"Model artifact saved to {self.model_output_path}")
        return metrics

    @staticmethod
    def _compute_global_importance(evaluation_pipeline, X_eval: pd.DataFrame) -> tuple[str, list[dict]]:
        """Group holdout mean |SHAP| or model weights back to the 19 MODEL_FEATURES."""
        try:
            X_sample = X_eval.iloc[: min(len(X_eval), 500)].copy()
            X_clean = evaluation_pipeline.named_steps["schema"].transform(X_sample)
            X_clean = evaluation_pipeline.named_steps["cleaner"].transform(X_clean)
            inner = evaluation_pipeline.named_steps["model"].regressor_
            preprocessor = inner.named_steps["preprocessor"]
            regressor = inner.named_steps["regressor"]
            X_trans = preprocessor.transform(X_clean)
            if hasattr(X_trans, "toarray"):
                X_trans = X_trans.toarray()
            X_trans = np.asarray(X_trans, dtype=float)
            feature_names = preprocessor.get_feature_names_out()

            class_name = regressor.__class__.__name__
            if any(tok in class_name for tok in ("Forest", "Tree", "XGB", "Cat")):
                explainer = shap.TreeExplainer(regressor)
                raw_shap = np.asarray(explainer.shap_values(X_trans), dtype=float)
                if raw_shap.ndim == 3:
                    raw_shap = raw_shap[:, :, 0]
                per_col = np.mean(np.abs(raw_shap), axis=0)
                method = "Mean |SHAP| on holdout (log1p(Salary))"
            elif hasattr(regressor, "coef_"):
                coef = np.abs(np.asarray(regressor.coef_, dtype=float).ravel())
                std = np.std(X_trans, axis=0)
                per_col = coef * np.where(std > 0, std, 1.0)
                method = "Standardized |coefficient| on holdout"
            elif hasattr(regressor, "feature_importances_"):
                per_col = np.asarray(regressor.feature_importances_, dtype=float).ravel()
                method = "Model feature_importances_"
            else:
                return "unavailable", []

            numeric_set = set(NUMERIC_FEATURES)
            grouped: list[tuple[str, float]] = []
            for field in MODEL_FEATURES:
                if field in numeric_set:
                    matches = [i for i, n in enumerate(feature_names) if n == f"num__{field}"]
                else:
                    matches = [i for i, n in enumerate(feature_names) if n.startswith(f"cat__{field}_")]
                score = float(np.sum(per_col[matches])) if matches else 0.0
                grouped.append((field, score))

            total = sum(score for _, score in grouped) or 1.0
            grouped.sort(key=lambda pair: pair[1], reverse=True)
            items = [
                {
                    "rank": idx,
                    "field": field,
                    "importance": round(score, 6),
                    "weight_percent": round(score / total * 100.0, 2),
                }
                for idx, (field, score) in enumerate(grouped, start=1)
            ]
            return method, items
        except Exception:
            return "unavailable", []


def main():
    trainer = SalaryModelTrainer(
        data_path=DATA_PATH,
        model_type=MODEL_TYPE,
        test_size=TEST_SIZE,
        random_state=RANDOM_STATE,
        rare_threshold=RARE_THRESHOLD,
    )
    trainer.train()


if __name__ == "__main__":
    main()
