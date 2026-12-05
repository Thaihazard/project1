"""Integration tests for ml_service FastAPI endpoints using ephemeral tmp_path CSV data."""
from pathlib import Path
import numpy as np
import pandas as pd
from fastapi.testclient import TestClient

from api_server import ModelManager, app
import api_server
from run_pipeline import SalaryModelTrainer


def _write_ephemeral_csv(csv_path: Path, n_rows: int = 80) -> None:
    """Create a temporary 19-feature dataset solely inside pytest tmp_path."""
    rng = np.random.default_rng(42)
    title_specs = [
        ("Software Engineer", "Engineering", 2, 75000),
        ("Senior Software Engineer", "Engineering", 4, 120000),
        ("Data Analyst", "Data", 2, 70000),
        ("Product Manager", "Product", 3, 105000),
    ]
    edu_specs = [
        ("High School", 0, 0.85),
        ("Bachelor's", 1, 1.0),
        ("Master's", 2, 1.15),
        ("PhD", 3, 1.3),
    ]
    rows = []
    for i in range(n_rows):
        title, family, seniority, base = title_specs[i % len(title_specs)]
        edu_label, edu_ord, edu_mult = edu_specs[i % len(edu_specs)]
        exp = float(round(rng.uniform(1.0, 15.0), 1))
        age = float(round(exp + rng.uniform(20.0, 26.0), 1))
        start_age = round(age - exp, 1)
        years_at_co = float(round(min(exp, rng.uniform(0.5, 6.0)), 1))
        hours = float(round(rng.uniform(35.0, 50.0), 1))
        projects = int(rng.integers(1, 12))
        job_changes = int(rng.integers(0, 5))
        absence = float(round(rng.uniform(0.0, 3.0), 1))
        loc_cost = int(rng.choice([1, 2, 3]))
        salary = float(round((base * edu_mult + exp * 2500 + loc_cost * 4000 + rng.normal(0, 2500)), 2))
        rows.append({
            "Age": age,
            "Gender": "Male" if i % 2 == 0 else "Female",
            "Education Level": edu_label,
            "Job Title": title,
            "Years of Experience": exp,
            "Education_Ordinal": edu_ord,
            "Career_Start_Age": start_age,
            "Seniority_Level": seniority,
            "Job_Family": family,
            "sim_avg_hours_per_week": hours,
            "sim_projects_completed": projects,
            "sim_years_at_company": years_at_co,
            "sim_num_job_changes": job_changes,
            "sim_employment_type": "Full-time" if i % 3 else "Contract",
            "sim_work_mode": ["Remote", "Hybrid", "Onsite"][i % 3],
            "sim_absence_days_per_month": absence,
            "sim_location_cost_level": loc_cost,
            "sim_company_size": ["1-50", "51-500", "500+"][i % 3],
            "sim_industry": ["Technology", "Finance"][i % 2],
            "Salary": max(30000.0, salary),
        })
    pd.DataFrame(rows).to_csv(csv_path, index=False)


def test_ml_service_lifecycle(tmp_path: Path, monkeypatch) -> None:
    missing_model = tmp_path / "best_salary_model.pkl"
    manager = ModelManager(model_path=missing_model)
    monkeypatch.setattr(api_server, "model_manager", manager)
    client = TestClient(app)

    # 1. Without a trained model, service stays up cleanly and reports model_loaded=False
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["model_loaded"] is False

    meta = client.get("/metadata")
    assert meta.status_code == 200
    assert meta.json()["model_loaded"] is False

    sample_payload = {
        "age": 30,
        "gender": "Female",
        "education_level": "Bachelor's",
        "job_title": "Software Engineer",
        "years_of_experience": 5.0,
        "sim_avg_hours_per_week": 42,
        "sim_projects_completed": 5,
        "sim_years_at_company": 2.0,
        "sim_num_job_changes": 1,
        "sim_employment_type": "Full-time",
        "sim_work_mode": "Hybrid",
        "sim_absence_days_per_month": 0.5,
        "sim_location_cost_level": 2,
        "sim_company_size": "51-500",
        "sim_industry": "Technology",
    }
    res_untrained = client.post("/predict", json=sample_payload)
    assert res_untrained.status_code == 503

    # 2. Train model from temporary CSV using the real ML branch trainer
    csv_path = tmp_path / "Salary_Data.csv"
    _write_ephemeral_csv(csv_path, n_rows=80)
    trainer = SalaryModelTrainer(
        data_path=csv_path,
        model_output_path=missing_model,
        model_type="xgboost",
        rare_threshold=5,
    )
    trainer.train()
    assert missing_model.is_file()

    # 3. Hot-reload via /reload endpoint
    monkeypatch.setenv("MODEL_PATH", str(missing_model))
    reloaded = client.post("/reload")
    assert reloaded.status_code == 200
    meta_data = reloaded.json()
    assert meta_data["model_loaded"] is True
    assert meta_data["model_type"] == "xgboost"
    assert "Software Engineer" in meta_data["job_titles"]
    assert meta_data["title_to_family"]["Software Engineer"] == "Engineering"
    assert meta_data["title_to_seniority"]["Software Engineer"] == 2

    # 4. Predict with auto-derived fields and verify real SHAP output
    pred_res = client.post("/predict", json=sample_payload)
    assert pred_res.status_code == 200
    body = pred_res.json()
    assert body["median_salary"] > 0
    assert body["model_version"] == "ml_branch_xgboost"
    assert "SHAP" in body["explanation_method"]
    assert len(body["contributions"]) == 19
    assert body["resolved_features"]["Career_Start_Age"] == 25.0
    assert body["resolved_features"]["Education_Ordinal"] == 1
    assert body["resolved_features"]["Job_Family"] == "Engineering"

    # 5. Consistency violation returns 422
    bad_payload = {**sample_payload, "sim_years_at_company": 10.0}
    bad_res = client.post("/predict", json=bad_payload)
    assert bad_res.status_code == 422
