"""Unit tests for fixed departments, manager team scoping, VN attendance formatting, and payroll proposals."""
from __future__ import annotations

from datetime import date, datetime, timezone

import pytest
from pydantic import ValidationError

from app.core.departments import (
    FIXED_DEPARTMENTS,
    group_titles_by_department,
    is_employee_in_manager_team,
    map_job_family_to_department,
)
from app.models.employee import Employee
from app.schemas.ai import AIMetadataOutput, AIPredictOutput, EmployeeSinglePredictOut, TeamInsightsOut, TeamPredictResultOut
from app.schemas.attendance import AttendanceOut, to_vn_datetime
from app.schemas.employee import EmployeeCreate, EmployeeUpdate
from app.schemas.payroll import PayrollProposalCreate


def _make_emp(
    emp_id: str,
    department: str,
    role: str = "employee",
    manager_id: str | None = None,
) -> Employee:
    return Employee(
        id=emp_id,
        full_name=f"User {emp_id}",
        title="Software Engineer",
        department=department,
        level="Mid",
        role=role,
        manager_id=manager_id,
        base_salary=20_000_000,
    )


def test_fixed_departments_validation_on_employee_schemas() -> None:
    assert FIXED_DEPARTMENTS == (
        "Engineering",
        "Data Platform",
        "Product",
        "Business Operations",
    )

    for dept in FIXED_DEPARTMENTS:
        payload = EmployeeCreate(
            full_name="Nguyen Van A",
            email=f"{dept.lower().replace(' ', '')}@example.com",
            title="Software Engineer",
            department=dept,  # type: ignore[arg-type]
            base_salary=22_000_000,
        )
        assert payload.department == dept

    with pytest.raises(ValidationError):
        EmployeeCreate(
            full_name="Invalid Dept",
            email="invalid@example.com",
            title="Software Engineer",
            department="Sales & Random",  # type: ignore[arg-type]
            base_salary=22_000_000,
        )

    with pytest.raises(ValidationError):
        EmployeeUpdate(department="Marketing")  # type: ignore[arg-type]


def test_is_employee_in_manager_team_rules() -> None:
    mgr_eng = _make_emp("EMP-1001", "Engineering", role="manager")
    emp_eng_direct = _make_emp("EMP-1005", "Engineering", manager_id="EMP-1001")
    emp_eng_unlinked = _make_emp("EMP-1006", "Engineering", manager_id=None)
    emp_other_dept_direct = _make_emp("EMP-1007", "Product", manager_id="EMP-1001")
    emp_other_dept = _make_emp("EMP-1008", "Product", manager_id="EMP-1003")

    # Manager does not manage themselves in team lists
    assert is_employee_in_manager_team(mgr_eng, mgr_eng) is False
    # Direct report in same department
    assert is_employee_in_manager_team(emp_eng_direct, mgr_eng) is True
    # Unlinked employee in same department (fallback by department)
    assert is_employee_in_manager_team(emp_eng_unlinked, mgr_eng) is True
    # Explicit direct report even if cross-dept
    assert is_employee_in_manager_team(emp_other_dept_direct, mgr_eng) is True
    # Employee in another department managed by someone else
    assert is_employee_in_manager_team(emp_other_dept, mgr_eng) is False


def test_vn_attendance_time_formatting_is_independent_of_host_timezone() -> None:
    # 01:30 UTC -> 08:30 ICT (+07:00), 10:45 UTC -> 17:45 ICT (+07:00)
    aware_in = datetime(2026, 11, 16, 1, 30, 0, tzinfo=timezone.utc)
    naive_out = datetime(2026, 11, 16, 10, 45, 0)  # naive UTC as returned by SQLite

    vn_in = to_vn_datetime(aware_in)
    vn_out = to_vn_datetime(naive_out)
    assert vn_in is not None and vn_in.strftime("%H:%M") == "08:30"
    assert vn_out is not None and vn_out.strftime("%H:%M") == "17:45"

    # Cross-midnight UTC -> next day in VN: 18:15 UTC on Nov 16 = 01:15 on Nov 17 ICT
    late_utc = datetime(2026, 11, 16, 18, 15, 0, tzinfo=timezone.utc)
    vn_late = to_vn_datetime(late_utc)
    assert vn_late is not None
    assert vn_late.strftime("%d/%m/%Y %H:%M") == "17/11/2026 01:15"

    out = AttendanceOut(
        id="ATT-1",
        employee_id="EMP-1005",
        employee_name="Test Employee",
        department="Engineering",
        attendance_date=date(2026, 11, 16),
        attendance_date_display="16/11/2026",
        check_in=aware_in,
        check_out=naive_out,
        check_in_display=vn_in.strftime("%H:%M"),
        check_out_display=vn_out.strftime("%H:%M"),
        worked_hours=round((vn_out - vn_in).total_seconds() / 3600.0, 2),
        status="checked_out",
    )
    dumped = out.model_dump(mode="json", by_alias=True)
    assert dumped["attendanceDateDisplay"] == "16/11/2026"
    assert dumped["checkIn"].endswith("+07:00")
    assert dumped["checkOut"].endswith("+07:00")
    assert dumped["checkInDisplay"] == "08:30"
    assert dumped["checkOutDisplay"] == "17:45"
    assert dumped["workedHours"] == 9.25
    assert dumped["timezone"] == "Asia/Ho_Chi_Minh"


def test_payroll_proposal_create_validation() -> None:
    valid = PayrollProposalCreate(
        employee_id="EMP-1005",
        proposed_change_percent=12.5,
        reason="Đạt KPI vượt mức và đang thấp hơn mức thị trường",
    )
    assert valid.proposed_change_percent == 12.5

    with pytest.raises(ValidationError):
        PayrollProposalCreate(
            employee_id="EMP-1005",
            proposed_change_percent=150.0,  # exceeds 100% cap
            reason="Too large",
        )

    with pytest.raises(ValidationError):
        PayrollProposalCreate(
            employee_id="EMP-1005",
            proposed_change_percent=10.0,
            reason="abc",  # shorter than min_length=4
        )


def test_department_job_title_grouping_and_mapping() -> None:
    assert map_job_family_to_department("Engineering") == "Engineering"
    assert map_job_family_to_department("Data") == "Data Platform"
    assert map_job_family_to_department("Product") == "Product"
    assert map_job_family_to_department("Design") == "Product"
    assert map_job_family_to_department("Marketing") == "Business Operations"
    assert map_job_family_to_department("HR") == "Business Operations"

    titles = [
        "Software Engineer",
        "Senior Software Engineer",
        "Data Analyst",
        "Product Manager",
        "UX Designer",
        "Financial Analyst",
        "Marketing Manager",
    ]
    t2f = {
        "Software Engineer": "Engineering",
        "Senior Software Engineer": "Engineering",
        "Data Analyst": "Data",
        "Product Manager": "Product",
        "UX Designer": "Design",
        "Financial Analyst": "Finance",
        "Marketing Manager": "Marketing",
    }
    grouped = group_titles_by_department(titles, t2f)
    assert set(grouped.keys()) == set(FIXED_DEPARTMENTS)
    assert grouped["Engineering"] == ["Senior Software Engineer", "Software Engineer"]
    assert grouped["Data Platform"] == ["Data Analyst"]
    assert grouped["Product"] == ["Product Manager", "UX Designer"]
    assert grouped["Business Operations"] == ["Financial Analyst", "Marketing Manager"]

    # Fallback when ML model has no titles yet still covers all 4 departments
    fallback_grouped = group_titles_by_department([], {})
    assert set(fallback_grouped.keys()) == set(FIXED_DEPARTMENTS)
    for dept in FIXED_DEPARTMENTS:
        assert len(fallback_grouped[dept]) >= 3


def test_manager_ai_prediction_schemas_serialize_camel_case() -> None:
    meta = AIMetadataOutput(
        service_available=True,
        model_loaded=True,
        titles_by_department={"Engineering": ["Software Engineer"]},
    )
    assert meta.model_dump(by_alias=True)["titlesByDepartment"] == {"Engineering": ["Software Engineer"]}

    pred = AIPredictOutput(
        min_salary=22_000_000,
        median_salary=25_000_000,
        max_salary=28_000_000,
        change_percent=13.6,
        model_version="ml_catboost",
        explanation_method="SHAP",
        contributions=[],
        disclaimer="Tham khảo",
    )
    single = EmployeeSinglePredictOut(
        employee_id="EMP-1005",
        employee_name="Nguyen Van A",
        department="Engineering",
        title="Software Engineer",
        current_salary=22_000_000,
        flag="Underpaid",
        prediction=pred,
    )
    assert single.model_dump(by_alias=True)["employeeId"] == "EMP-1005"

    team_res = TeamPredictResultOut(
        total_team_members=4,
        predicted_count=4,
        failed_count=0,
        insights=TeamInsightsOut(
            manager_id="EMP-1001",
            manager_name="Manager Eng",
            department="Engineering",
            team_size=4,
            average_kpi=88.5,
            pending_proposals_count=1,
            pending_leave_count=0,
            pending_overtime_count=1,
            underpaid_count=1,
            in_range_count=3,
            overpaid_count=0,
            members=[],
        ),
    )
    dumped = team_res.model_dump(by_alias=True)
    assert dumped["totalTeamMembers"] == 4
    assert dumped["predictedCount"] == 4
