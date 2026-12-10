from datetime import date

import pytest

from app.models.employee import Employee
from app.services.employee_level import (
    employee_to_ml_predict_body,
    infer_level_from_experience,
    resolve_employee_level,
)


@pytest.mark.parametrize(
    ("years", "expected"),
    [
        (None, "Fresher"),
        (0.0, "Fresher"),
        (0.9, "Fresher"),
        (1.0, "Junior"),
        (1.9, "Junior"),
        (2.0, "Mid"),
        (2.9, "Mid"),
        (3.0, "Senior"),
        (4.9, "Senior"),
        (5.0, "Lead"),
        (9.5, "Lead"),
    ],
)
def test_infer_level_thresholds(years: float | None, expected: str) -> None:
    assert infer_level_from_experience(years) == expected


def test_resolve_level_allows_hr_override() -> None:
    assert resolve_employee_level(1.5, None) == "Junior"
    assert resolve_employee_level(1.5, "") == "Junior"
    assert resolve_employee_level(1.5, "auto") == "Junior"
    assert resolve_employee_level(1.5, "Senior") == "Senior"


def test_employee_to_ml_predict_body_clamps_constraints() -> None:
    emp = Employee(
        id="EMP-TEST",
        full_name="Test User",
        title="Software Engineer",
        department="Engineering",
        level="Mid",
        role="employee",
        base_salary=25_000_000,
        years_experience=2.5,
        age=26,
        gender="Female",
        education_level="Bachelor's",
        hire_date=date(2024, 1, 1),
        sim_years_at_company=4.0,  # intentionally exceeds years_experience
    )
    body = employee_to_ml_predict_body(emp)
    assert body["years_of_experience"] == 2.5
    assert body["sim_years_at_company"] == 2.5
    assert body["career_start_age"] == 23.5
    assert body["current_salary"] == 25_000_000


def test_employee_create_rejects_under_18_career_start_age() -> None:
    from pydantic import ValidationError
    from app.schemas.employee import EmployeeCreate

    with pytest.raises(ValidationError):
        EmployeeCreate(
            full_name="Test Underage",
            email="underage@example.com",
            title="Software Engineer",
            department="Engineering",
            base_salary=20_000_000,
            age=25,
            years_experience=10,
        )
