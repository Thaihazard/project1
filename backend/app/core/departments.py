"""Fixed 4-department definitions and shared Manager team-scoping helper."""
from __future__ import annotations

from typing import Literal

from sqlalchemy import and_, or_

from app.models.employee import Employee

FIXED_DEPARTMENT_SPECS: tuple[tuple[str, str], ...] = (
    ("DEPT-ENG", "Engineering"),
    ("DEPT-DATA", "Data Platform"),
    ("DEPT-PROD", "Product"),
    ("DEPT-OPS", "Business Operations"),
)

FIXED_DEPARTMENTS: tuple[str, ...] = tuple(name for _, name in FIXED_DEPARTMENT_SPECS)

DepartmentLiteral = Literal["Engineering", "Data Platform", "Product", "Business Operations"]


def manager_team_filter(manager: Employee):
    """Return SQLAlchemy predicate matching employees managed by `manager` (direct report or same department)."""
    return and_(
        Employee.id != manager.id,
        or_(
            Employee.manager_id == manager.id,
            Employee.department == manager.department,
        ),
    )


def is_employee_in_manager_team(employee: Employee, manager: Employee) -> bool:
    """In-memory check matching `manager_team_filter`."""
    if employee.id == manager.id:
        return False
    return employee.manager_id == manager.id or employee.department == manager.department
