"""Fixed 4-department definitions, job-title grouping, and Manager team-scoping helpers."""
from __future__ import annotations

from typing import Literal, Mapping, Sequence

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

JOB_FAMILY_TO_DEPARTMENT_KEYWORDS: tuple[tuple[str, str], ...] = (
    ("engineering", "Engineering"),
    ("software", "Engineering"),
    ("developer", "Engineering"),
    ("devops", "Engineering"),
    ("it", "Engineering"),
    ("data", "Data Platform"),
    ("analytics", "Data Platform"),
    ("bi", "Data Platform"),
    ("machine learning", "Data Platform"),
    ("product", "Product"),
    ("design", "Product"),
    ("ux", "Product"),
    ("ui", "Product"),
    ("management", "Product"),
)

FALLBACK_TITLES_BY_DEPARTMENT: dict[str, list[str]] = {
    "Engineering": [
        "Junior Developer",
        "Software Engineer",
        "Senior Software Engineer",
        "Director of Engineering",
    ],
    "Data Platform": [
        "Data Analyst",
        "Business Intelligence Analyst",
        "Data Scientist",
        "Senior Data Scientist",
    ],
    "Product": [
        "UX Designer",
        "Product Manager",
        "Project Manager",
        "Senior Product Manager",
    ],
    "Business Operations": [
        "Business Analyst",
        "Financial Analyst",
        "Marketing Manager",
        "Operations Manager",
        "HR Manager",
    ],
}


def map_job_family_to_department(job_family: str | None, job_title: str | None = None) -> str:
    """Map an ML Job_Family (and optional Job Title hint) to one of the 4 fixed departments."""
    fam = (job_family or "").strip().lower()
    if fam:
        for keyword, dept in JOB_FAMILY_TO_DEPARTMENT_KEYWORDS:
            if keyword == "it" or keyword == "bi":
                tokens = fam.replace("/", " ").replace("-", " ").split()
                if keyword in tokens:
                    return dept
            elif keyword in fam:
                return dept
        return "Business Operations"

    title_low = (job_title or "").strip().lower()
    if title_low:
        for keyword, dept in JOB_FAMILY_TO_DEPARTMENT_KEYWORDS:
            if keyword in ("it", "bi"):
                tokens = title_low.replace("/", " ").replace("-", " ").split()
                if keyword in tokens:
                    return dept
            elif keyword in title_low:
                return dept
    return "Business Operations"


def group_titles_by_department(
    job_titles: Sequence[str],
    title_to_family: Mapping[str, str] | None = None,
) -> dict[str, list[str]]:
    """Group ML job titles cleanly across the 4 fixed departments, with safe fallbacks."""
    grouped: dict[str, list[str]] = {dept: [] for dept in FIXED_DEPARTMENTS}
    seen: dict[str, set[str]] = {dept: set() for dept in FIXED_DEPARTMENTS}
    family_map = title_to_family or {}

    for raw_title in job_titles:
        title = str(raw_title).strip()
        if not title:
            continue
        dept = map_job_family_to_department(family_map.get(title), title)
        if title not in seen[dept]:
            seen[dept].add(title)
            grouped[dept].append(title)

    for dept in FIXED_DEPARTMENTS:
        if not grouped[dept]:
            grouped[dept] = list(FALLBACK_TITLES_BY_DEPARTMENT[dept])
        else:
            grouped[dept].sort()
    return grouped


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
