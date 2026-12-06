"""API smoke & workflow tests for Swagger disablement, employees, payroll, and AI HR."""
from __future__ import annotations

from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.schemas.ai import AIMetadataOutput, AIModelReportOut, FeatureImportanceOut
from app.services.ai_engine import salary_prediction_service


def _login_hr(client: TestClient) -> dict[str, str]:
    res = client.post(
        "/api/v1/auth/login",
        json={"username": "hr", "password": settings.demo_admin_password},
    )
    assert res.status_code == 200, res.text
    token = res.json()["accessToken"]
    return {"Authorization": f"Bearer {token}"}


def test_swagger_and_budget_simulation_removed() -> None:
    with TestClient(app) as client:
        assert client.get("/docs").status_code == 404
        assert client.get("/redoc").status_code == 404
        assert client.get("/openapi.json").status_code == 404

        headers = _login_hr(client)
        res = client.post(
            "/api/v1/ai-salary/budget-simulation",
            json={"kpiWeight": 50, "tenureWeight": 20, "currentBudget": 1000000},
            headers=headers,
        )
        assert res.status_code == 404


def test_employee_auto_level_edit_and_mid_period_termination_payroll(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_metadata() -> AIMetadataOutput:
        return AIMetadataOutput(
            service_available=True,
            model_loaded=True,
            model_type="xgboost",
            metrics={"MAE": 3000.0, "RMSE": 4000.0, "R2": 0.94},
            training_rows=500,
            usd_to_vnd_rate=26000.0,
            train_salary_period="year",
            currency="VND",
            salary_period="month",
            job_titles=["Software Engineer"],
            title_to_family={"Software Engineer": "Engineering"},
            title_to_seniority={"Software Engineer": 2},
            categories={"Gender": ["Male", "Female"], "Education Level": ["Bachelor's"]},
        )

    async def fake_report() -> AIModelReportOut:
        return AIModelReportOut(
            service_available=True,
            model_loaded=True,
            model_type="xgboost",
            metrics={"MAE": 3000.0, "RMSE": 4000.0, "R2": 0.94},
            training_rows=500,
            importance_method="Mean |SHAP| on holdout",
            feature_importances=[
                FeatureImportanceOut(rank=1, field="Years of Experience", feature="Số năm kinh nghiệm", importance=0.42, weight_percent=42.0),
                FeatureImportanceOut(rank=2, field="Job Title", feature="Chức danh", importance=0.31, weight_percent=31.0),
            ],
        )

    async def fake_predict_batch(items: list[dict]) -> dict:
        results = []
        for item in items:
            cur = float(item["payload"].get("current_salary", 20_000_000))
            med = round(cur * 1.25)
            results.append({
                "employee_id": item["employee_id"],
                "prediction": {
                    "min_salary": round(med * 0.9),
                    "median_salary": med,
                    "max_salary": round(med * 1.1),
                    "annual_median_vnd": med * 12,
                    "raw_median_usd": round((med * 12) / 26000.0, 2),
                    "usd_to_vnd_rate": 26000.0,
                    "change_percent": 25.0,
                    "currency": "VND",
                    "salary_period": "month",
                    "model_version": "ml_branch_xgboost",
                    "explanation_method": "SHAP (TreeExplainer)",
                    "contributions": [
                        {
                            "field": "Years of Experience",
                            "feature": "Số năm kinh nghiệm",
                            "impact": 0.15,
                            "percent_impact": 16.2,
                            "explanation": "Đóng góp tích cực",
                        }
                    ],
                    "resolved_features": {"Age": 27, "Job Title": "Software Engineer"},
                    "disclaimer": "Tham khảo",
                },
            })
        return {"results": results, "errors": []}

    monkeypatch.setattr(salary_prediction_service, "get_metadata", fake_metadata)
    monkeypatch.setattr(salary_prediction_service, "get_model_report", fake_report)
    monkeypatch.setattr(salary_prediction_service, "predict_batch", fake_predict_batch)

    with TestClient(app) as client:
        headers = _login_hr(client)
        unique_email = f"smoke.{date.today().isoformat()}.{id(client)}@example.com"

        # 1. Create employee with 1.5 years experience -> auto level Junior
        create_res = client.post(
            "/api/v1/employees",
            headers=headers,
            json={
                "fullName": "Pham Smoke Test",
                "email": unique_email,
                "title": "Software Engineer",
                "department": "Engineering",
                "role": "employee",
                "baseSalary": 22_000_000,
                "yearsExperience": 1.5,
                "age": 25,
                "gender": "Female",
                "educationLevel": "Bachelor's",
                "hireDate": "2026-11-01",
                "dependentsCount": 1,
            },
        )
        assert create_res.status_code == 201, create_res.text
        created = create_res.json()
        assert created["level"] == "Junior"
        emp_id = created["id"]

        # 2. Update yearsExperience to 5.5 -> auto updates level to Lead, then HR overrides to Senior
        patch_auto = client.patch(f"/api/v1/employees/{emp_id}", headers=headers, json={"yearsExperience": 5.5})
        assert patch_auto.status_code == 200
        assert patch_auto.json()["level"] == "Lead"

        patch_override = client.patch(f"/api/v1/employees/{emp_id}", headers=headers, json={"level": "Senior"})
        assert patch_override.status_code == 200
        assert patch_override.json()["level"] == "Senior"

        # 3. Terminate employee mid-month (2026-11-15), then calculate Nov 2026 payroll -> still included & prorated!
        term_res = client.delete(f"/api/v1/employees/{emp_id}", params={"termination_date": "2026-11-15"}, headers=headers)
        assert term_res.status_code == 200
        assert term_res.json()["isActive"] is False
        assert term_res.json()["terminationDate"] == "2026-11-15"

        period_id = f"2026-11-T{id(client) % 10000}"
        per_res = client.post(
            "/api/v1/payroll/periods",
            headers=headers,
            json={"id": period_id, "name": "Tháng 11/2026 Test", "startDate": "2026-11-01", "endDate": "2026-11-30"},
        )
        assert per_res.status_code == 201, per_res.text

        calc_res = client.post("/api/v1/payroll/calculate", headers=headers, json={"payPeriodId": period_id})
        assert calc_res.status_code == 200, calc_res.text
        slips = calc_res.json()
        emp_slip = next((s for s in slips if s["employeeId"] == emp_id), None)
        assert emp_slip is not None
        assert emp_slip["employeeActive"] is False
        assert emp_slip["actualWorkingDays"] < emp_slip["standardWorkingDays"]
        assert emp_slip["baseSalary"] < 22_000_000
        assert emp_slip["insuranceDeduction"] > 0

        # 4. Approve period and export ML CSV
        app_res = client.post(f"/api/v1/payroll/periods/{period_id}/approve", headers=headers)
        assert app_res.status_code == 200

        ml_csv_res = client.get("/api/v1/payroll/export-ml-csv", params={"payPeriodId": period_id}, headers=headers)
        assert ml_csv_res.status_code == 200
        assert "Salary" in ml_csv_res.text
        assert "Software Engineer" in ml_csv_res.text

        # 5. Company AI batch prediction + HR insights + CSV exports
        batch_res = client.post("/api/v1/ai-salary/predict-company", headers=headers)
        assert batch_res.status_code == 200, batch_res.text
        assert batch_res.json()["predictedCount"] >= 1

        report_csv = client.get("/api/v1/ai-salary/model-report/export", headers=headers)
        assert report_csv.status_code == 200
        assert "Years of Experience" in report_csv.text

        pred_csv = client.get("/api/v1/ai-salary/predictions/export", headers=headers)
        assert pred_csv.status_code == 200
        assert "Top yếu tố ảnh hưởng (SHAP)" in pred_csv.text

        ml_log_csv = client.get("/api/v1/ai-salary/predictions/export-ml-csv", headers=headers)
        assert ml_log_csv.status_code == 200
        assert "Predicted_Salary_USD" in ml_log_csv.text
