import csv
import io
import logging
import secrets
from datetime import date
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from pydantic import ValidationError
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_roles
from app.core.database import get_db
from app.core.departments import FIXED_DEPARTMENT_SPECS, is_employee_in_manager_team
from app.core.security import hash_password
from app.crud.crud_employee import list_employees
from app.models.compensation_history import EmployeeCompensationHistory
from app.models.employee import Employee
from app.models.payroll import PayPeriod, PaySlip
from app.models.performance_assessment import EmployeePerformanceAssessment
from app.models.user import User
from app.schemas.employee import (
    DepartmentSummaryOut,
    EmployeeAssessmentCreate,
    EmployeeCreate,
    EmployeeEmailUpdate,
    EmployeeImportResult,
    EmployeeOut,
    EmployeeSalaryUpdate,
    EmployeeUpdate,
)
from app.services.employee_level import infer_level_from_experience, resolve_employee_level
from app.services.payroll_calculator import recalculate_slip

router = APIRouter(prefix="/employees", tags=["employees"])
logger = logging.getLogger(__name__)
MAX_IMPORT_BYTES = 5 * 1024 * 1024
MAX_IMPORT_ROWS = 500
REQUIRED_IMPORT_COLUMNS = {"full_name", "email", "title", "department", "base_salary"}

OPTIONAL_IMPORT_FIELDS = (
    "years_experience",
    "certification_count",
    "hire_date",
    "dependents_count",
    "age",
    "gender",
    "education_level",
    "job_family",
    "seniority_level",
    "sim_avg_hours_per_week",
    "sim_projects_completed",
    "sim_years_at_company",
    "sim_num_job_changes",
    "sim_employment_type",
    "sim_work_mode",
    "sim_absence_days_per_month",
    "sim_location_cost_level",
    "sim_company_size",
    "sim_industry",
    "level",
)


def make_employee_and_user(payload: EmployeeCreate, resolved_manager_id: str | None = None) -> tuple[Employee, User]:
    employee_id = f"EMP-{uuid4().hex[:12].upper()}"
    resolved_level = resolve_employee_level(payload.years_experience, payload.level)
    exp = payload.years_experience
    sim_years = payload.sim_years_at_company
    if sim_years is None and exp is not None:
        sim_years = min(1.0, exp)
    age = payload.age
    if age is None and exp is not None:
        age = max(22.0, exp + 22.0)

    employee = Employee(
        id=employee_id,
        full_name=payload.full_name,
        email=payload.email,
        title=payload.title,
        department=payload.department,
        level=resolved_level,
        role=payload.role,
        manager_id=None if payload.role == "manager" else (payload.manager_id or resolved_manager_id),
        base_salary=payload.base_salary,
        kpi_score=payload.kpi_score,
        soft_skill_score=payload.soft_skill_score,
        years_experience=exp,
        certification_count=payload.certification_count,
        hire_date=payload.hire_date or date.today(),
        dependents_count=payload.dependents_count,
        age=age,
        gender=payload.gender or "Male",
        education_level=payload.education_level or "Bachelor's",
        job_family=payload.job_family,
        seniority_level=payload.seniority_level,
        sim_avg_hours_per_week=payload.sim_avg_hours_per_week if payload.sim_avg_hours_per_week is not None else 40.0,
        sim_projects_completed=payload.sim_projects_completed if payload.sim_projects_completed is not None else 3.0,
        sim_years_at_company=sim_years,
        sim_num_job_changes=payload.sim_num_job_changes if payload.sim_num_job_changes is not None else 1,
        sim_employment_type=payload.sim_employment_type or "Full-time",
        sim_work_mode=payload.sim_work_mode or "Hybrid",
        sim_absence_days_per_month=payload.sim_absence_days_per_month if payload.sim_absence_days_per_month is not None else 0.5,
        sim_location_cost_level=payload.sim_location_cost_level if payload.sim_location_cost_level is not None else 2,
        sim_company_size=payload.sim_company_size or "51-500",
        sim_industry=payload.sim_industry or "Technology",
    )
    # If HR leaves this blank, the random password is unusable and the employee signs in with Google.
    user = User(
        id=f"USR-{uuid4().hex[:12].upper()}",
        username=employee_id,
        email=payload.email,
        password_hash=hash_password(payload.initial_password or secrets.token_urlsafe(48)),
        role=payload.role,
        employee_id=employee_id,
    )
    return employee, user


async def ensure_emails_available(db: AsyncSession, emails: list[str], exclude_employee_id: str | None = None) -> None:
    normalized = [e.strip().lower() for e in emails if e and e.strip()]
    if not normalized:
        return
    emp_stmt = select(Employee.id, Employee.email, Employee.is_active).where(func.lower(Employee.email).in_(normalized))
    user_stmt = select(User.username, User.email).where(func.lower(User.email).in_(normalized))
    if exclude_employee_id:
        emp_stmt = emp_stmt.where(Employee.id != exclude_employee_id)
        user_stmt = user_stmt.where(or_(User.employee_id.is_(None), User.employee_id != exclude_employee_id))

    emp_row = (await db.execute(emp_stmt.limit(1))).first()
    if emp_row:
        emp_id, emp_email, is_active = emp_row
        if not is_active:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                f"Email {emp_email} đang thuộc hồ sơ nhân viên đã nghỉ việc ({emp_id}). Hãy bấm 'Khôi phục' hồ sơ cũ hoặc dùng email khác.",
            )
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Email {emp_email} đã được sử dụng bởi nhân viên {emp_id}.",
        )

    user_row = (await db.execute(user_stmt.limit(1))).first()
    if user_row:
        username, user_email = user_row
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Email {user_email} đã được liên kết với tài khoản '{username}'.",
        )


async def _record_salary_change(
    db: AsyncSession,
    employee: Employee,
    new_base_salary: int,
    changed_by: str,
    reason: str = "Salary updated by HR",
) -> None:
    if new_base_salary == employee.base_salary:
        return
    effective_date = date.today()
    latest_history = await db.scalar(
        select(EmployeeCompensationHistory)
        .where(
            EmployeeCompensationHistory.employee_id == employee.id,
            EmployeeCompensationHistory.effective_to.is_(None),
        )
        .order_by(EmployeeCompensationHistory.effective_from.desc())
        .limit(1)
    )
    if latest_history:
        latest_history.effective_to = effective_date
    db.add(
        EmployeeCompensationHistory(
            id=f"CH-{uuid4().hex[:20].upper()}",
            employee_id=employee.id,
            base_salary=new_base_salary,
            effective_from=effective_date,
            change_reason=reason,
            changed_by=changed_by,
        )
    )
    employee.base_salary = new_base_salary
    draft_rows = await db.execute(
        select(PaySlip, PayPeriod)
        .join(PayPeriod, PayPeriod.id == PaySlip.pay_period_id)
        .where(PaySlip.employee_id == employee.id, PaySlip.status == "draft")
    )
    for slip, period in draft_rows:
        if period.status != "approved":
            slip.base_salary = employee.base_salary
            recalculate_slip(slip, dependents_count=employee.dependents_count)


async def _find_department_manager_id(db: AsyncSession, department: str, exclude_id: str | None = None) -> str | None:
    stmt = (
        select(Employee.id)
        .where(
            Employee.department == department,
            Employee.role == "manager",
            Employee.is_active.is_(True),
        )
        .order_by(Employee.id)
        .limit(1)
    )
    if exclude_id:
        stmt = stmt.where(Employee.id != exclude_id)
    return await db.scalar(stmt)


@router.get("/departments", response_model=list[DepartmentSummaryOut])
async def list_departments(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
) -> list[DepartmentSummaryOut]:
    active_emps = list(await db.scalars(select(Employee).where(Employee.is_active.is_(True)).order_by(Employee.id)))
    results: list[DepartmentSummaryOut] = []
    for dept_id, dept_name in FIXED_DEPARTMENT_SPECS:
        dept_members = [e for e in active_emps if e.department == dept_name]
        mgr = next((e for e in dept_members if e.role == "manager"), None)
        results.append(
            DepartmentSummaryOut(
                id=dept_id,
                name=dept_name,
                manager_id=mgr.id if mgr else None,
                manager_name=mgr.full_name if mgr else None,
                employee_count=len(dept_members),
            )
        )
    return results


@router.get("/me", response_model=EmployeeOut)
async def get_my_employee_profile(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> EmployeeOut:
    if not user.employee_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No employee profile is linked to this account")
    employee = await db.get(Employee, user.employee_id)
    if employee is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee profile not found")
    return employee


@router.get("", response_model=list[EmployeeOut])
async def employees(db: AsyncSession = Depends(get_db), user: User = Depends(require_roles("manager", "hr"))) -> list[EmployeeOut]:
    return await list_employees(db, user.employee_id if user.role == "manager" else None)


def _raise_integrity_error(exc: IntegrityError, context: str) -> None:
    logger.exception("Database IntegrityError during %s", context)
    orig_msg = str(getattr(exc, "orig", exc)).lower()
    if any(token in orig_msg for token in ("unique", "duplicate")):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Email hoặc mã nhân viên đã tồn tại trong hệ thống.",
        ) from exc
    raise HTTPException(
        status.HTTP_500_INTERNAL_SERVER_ERROR,
        f"Lỗi ràng buộc cơ sở dữ liệu khi {context}. Kiểm tra log backend để xem chi tiết.",
    ) from exc


@router.post("", response_model=EmployeeOut, status_code=status.HTTP_201_CREATED)
async def create_employee(
    payload: EmployeeCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("hr")),
) -> EmployeeOut:
    await ensure_emails_available(db, [payload.email])
    dept_manager_id = (
        None
        if payload.role == "manager"
        else (payload.manager_id or await _find_department_manager_id(db, payload.department))
    )
    employee, account = make_employee_and_user(payload, resolved_manager_id=dept_manager_id)
    try:
        # Flush parent Employee before dependent User and CompensationHistory (required by PostgreSQL FKs)
        db.add(employee)
        await db.flush()
        if employee.role == "manager":
            # Auto-link unassigned active employees in this department to the new department manager
            unassigned = list(
                await db.scalars(
                    select(Employee).where(
                        Employee.department == employee.department,
                        Employee.role != "manager",
                        Employee.manager_id.is_(None),
                        Employee.id != employee.id,
                    )
                )
            )
            for member in unassigned:
                member.manager_id = employee.id
        db.add(account)
        await db.flush()
        db.add(
            EmployeeCompensationHistory(
                id=f"CH-{uuid4().hex[:20].upper()}",
                employee_id=employee.id,
                base_salary=employee.base_salary,
                effective_from=employee.hire_date or date.today(),
                change_reason="Initial salary on employee creation",
                changed_by=user.id,
            )
        )
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        _raise_integrity_error(exc, "tạo hồ sơ nhân viên")
    await db.refresh(employee)
    return employee


@router.patch("/{employee_id}", response_model=EmployeeOut)
async def update_employee(
    employee_id: str,
    payload: EmployeeUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("hr")),
) -> EmployeeOut:
    employee = await db.get(Employee, employee_id)
    if employee is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee not found")

    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        return employee

    if "email" in updates and updates["email"] is not None:
        if updates["email"] != (employee.email or "").lower():
            await ensure_emails_available(db, [updates["email"]], exclude_employee_id=employee.id)
            linked_user = await db.scalar(
                select(User).where(User.employee_id == employee.id, User.role != "disabled")
            )
            if linked_user is not None:
                linked_user.email = updates["email"]

    # Validate merged ML numeric constraints before applying (minimum hiring/career start age = 18)
    merged_age = updates.get("age", employee.age)
    merged_exp = updates.get("years_experience", employee.years_experience)
    merged_tenure = updates.get("sim_years_at_company", employee.sim_years_at_company)
    if merged_age is not None and merged_exp is not None and (merged_age - merged_exp) < 18:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Tuổi bắt đầu đi làm (tuổi - số năm kinh nghiệm) phải từ 18 tuổi trở lên",
        )
    if merged_tenure is not None and merged_exp is not None and merged_tenure > merged_exp:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Thâm niên tại công ty không được vượt quá tổng số năm kinh nghiệm",
        )

    # Auto-update level when years_experience changes unless HR explicitly supplied a level override
    if "years_experience" in updates and "level" not in updates:
        updates["level"] = infer_level_from_experience(updates["years_experience"])
    elif "level" in updates and (updates["level"] is None or updates["level"].lower() == "auto"):
        updates["level"] = infer_level_from_experience(merged_exp)

    if "base_salary" in updates and updates["base_salary"] is not None:
        await _record_salary_change(db, employee, updates.pop("base_salary"), user.id)

    if "role" in updates and updates["role"] is not None:
        linked_user = await db.scalar(
            select(User).where(User.employee_id == employee.id, User.role != "disabled")
        )
        if linked_user is not None:
            linked_user.role = updates["role"]

    target_role = updates.get("role", employee.role)
    target_dept = updates.get("department", employee.department)
    if target_role == "manager":
        updates["manager_id"] = None
    elif ("department" in updates or "role" in updates) and "manager_id" not in updates:
        updates["manager_id"] = await _find_department_manager_id(db, target_dept, exclude_id=employee.id)

    for field, value in updates.items():
        setattr(employee, field, value)

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Email or unique field conflicts with an existing record") from exc
    await db.refresh(employee)
    return employee


@router.post("/import", response_model=EmployeeImportResult, status_code=status.HTTP_201_CREATED)
async def import_employees(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("hr")),
) -> EmployeeImportResult:
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "Upload a UTF-8 CSV file")
    raw = await file.read(MAX_IMPORT_BYTES + 1)
    if len(raw) > MAX_IMPORT_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "CSV file must be 5 MB or smaller")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "CSV must use UTF-8 encoding") from exc

    reader = csv.DictReader(io.StringIO(text, newline=""))
    original_headers = reader.fieldnames or []
    header_map = {header.strip().lower(): header for header in original_headers if header}
    missing = REQUIRED_IMPORT_COLUMNS - header_map.keys()
    if missing:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Missing CSV columns: {', '.join(sorted(missing))}")

    parsed: list[tuple[int, EmployeeCreate]] = []
    errors: list[str] = []
    row_count = 0
    for line_number, raw_row in enumerate(reader, start=2):
        if not raw_row or not any((value or "").strip() for value in raw_row.values()):
            continue
        row_count += 1
        if row_count > MAX_IMPORT_ROWS:
            raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, f"CSV may contain at most {MAX_IMPORT_ROWS} employees")
        values: dict[str, object] = {key: raw_row.get(header, "") for key, header in header_map.items()}
        for optional_feature in OPTIONAL_IMPORT_FIELDS:
            if optional_feature in values and not str(values[optional_feature] or "").strip():
                values.pop(optional_feature, None)
        for key, default in (("role", "employee"), ("kpi_score", "80"), ("soft_skill_score", "4")):
            if not str(values.get(key, "") or "").strip():
                values[key] = default
        try:
            parsed.append((line_number, EmployeeCreate.model_validate(values)))
        except ValidationError as exc:
            errors.append(f"Row {line_number}: invalid employee data ({exc})")

    if not parsed and not errors:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "CSV contains no employee rows")
    seen: set[str] = set()
    for line_number, employee in parsed:
        if employee.email in seen:
            errors.append(f"Row {line_number}: duplicate email in file")
        seen.add(employee.email)
    if errors:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, {"message": "CSV validation failed", "errors": errors[:30]})

    await ensure_emails_available(db, [employee.email for _, employee in parsed])
    dept_managers: dict[str, str | None] = {}
    for _, dept_name in FIXED_DEPARTMENT_SPECS:
        dept_managers[dept_name] = await _find_department_manager_id(db, dept_name)
    records = [
        make_employee_and_user(
            emp_in,
            resolved_manager_id=None if emp_in.role == "manager" else dept_managers.get(emp_in.department),
        )
        for _, emp_in in parsed
    ]
    try:
        # Flush parent Employees before dependent Users and CompensationHistory (PostgreSQL FK order)
        db.add_all([employee for employee, _account in records])
        await db.flush()
        db.add_all([account for _employee, account in records])
        await db.flush()
        db.add_all(
            [
                EmployeeCompensationHistory(
                    id=f"CH-{uuid4().hex[:20].upper()}",
                    employee_id=employee.id,
                    base_salary=employee.base_salary,
                    effective_from=employee.hire_date or date.today(),
                    change_reason="Initial salary from employee CSV import",
                    changed_by=user.id,
                )
                for employee, _account in records
            ]
        )
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        _raise_integrity_error(exc, "nhập CSV nhân viên")
    for employee, _user in records:
        await db.refresh(employee)
    return EmployeeImportResult(created_count=len(records), employees=[employee for employee, _user in records])


@router.patch("/{employee_id}/email", response_model=EmployeeOut)
async def update_employee_email(
    employee_id: str,
    payload: EmployeeEmailUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("hr")),
) -> EmployeeOut:
    employee = await db.get(Employee, employee_id)
    if employee is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee not found")
    email = payload.email.strip().lower()
    if len(email) > 255 or email.count("@") != 1 or any(char.isspace() for char in email):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "A valid email address is required")
    await ensure_emails_available(db, [email], exclude_employee_id=employee_id)
    employee.email = email
    linked_user = await db.scalar(select(User).where(User.employee_id == employee.id, User.role != "disabled"))
    if linked_user is not None:
        linked_user.email = email
    await db.commit()
    await db.refresh(employee)
    return employee


@router.patch("/{employee_id}/salary", response_model=EmployeeOut)
async def update_employee_salary(
    employee_id: str,
    payload: EmployeeSalaryUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("hr")),
) -> EmployeeOut:
    employee = await db.get(Employee, employee_id)
    if employee is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee not found")
    await _record_salary_change(db, employee, payload.base_salary, user.id)
    await db.commit()
    await db.refresh(employee)
    return employee


@router.post("/{employee_id}/assessments", status_code=status.HTTP_201_CREATED)
async def record_employee_assessment(
    employee_id: str,
    payload: EmployeeAssessmentCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("manager", "hr")),
) -> dict[str, str | int | float | None]:
    employee = await db.get(Employee, employee_id)
    if employee is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee not found")
    if user.role == "manager":
        manager = await db.get(Employee, user.employee_id) if user.employee_id else None
        if manager is None or not is_employee_in_manager_team(employee, manager):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Bạn chỉ có thể đánh giá nhân viên thuộc phòng ban mình quản lý")
    values = payload.model_dump(exclude={"notes"})
    if not any(value is not None for value in values.values()):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Provide at least one assessment value")
    for field, value in values.items():
        if value is not None:
            setattr(employee, field, value)
    if payload.years_experience is not None:
        employee.level = infer_level_from_experience(employee.years_experience)
    assessment = EmployeePerformanceAssessment(
        id=f"PA-{uuid4().hex[:20].upper()}",
        employee_id=employee.id,
        assessed_on=date.today(),
        kpi_score=employee.kpi_score,
        soft_skill_score=employee.soft_skill_score,
        years_experience=employee.years_experience,
        certification_count=employee.certification_count,
        notes=payload.notes,
        assessed_by=user.id,
    )
    db.add(assessment)
    await db.commit()
    return {
        "id": assessment.id,
        "employee_id": employee.id,
        "assessed_on": assessment.assessed_on.isoformat(),
        "kpi_score": assessment.kpi_score,
        "soft_skill_score": assessment.soft_skill_score,
        "years_experience": assessment.years_experience,
        "certification_count": assessment.certification_count,
        "level": employee.level,
    }


@router.delete("/{employee_id}", response_model=EmployeeOut)
async def deactivate_employee(
    employee_id: str,
    termination_date: date | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("hr")),
) -> EmployeeOut:
    employee = await db.get(Employee, employee_id)
    if employee is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee not found")
    if employee.is_active:
        employee.is_active = False
        employee.termination_date = termination_date or date.today()
        account = await db.scalar(
            select(User).where(User.employee_id == employee.id, User.role != "disabled")
        )
        if account is not None:
            account.role = "disabled"
            account.username = f"former-{uuid4().hex}"
            account.email = None
            account.firebase_uid = None
            account.password_hash = hash_password(secrets.token_urlsafe(48))
        await db.commit()
        await db.refresh(employee)
    return employee


@router.post("/{employee_id}/restore", response_model=EmployeeOut)
async def restore_employee(
    employee_id: str,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("hr")),
) -> EmployeeOut:
    employee = await db.get(Employee, employee_id)
    if employee is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee not found")
    if not employee.is_active:
        if employee.role not in {"employee", "manager"}:
            raise HTTPException(status.HTTP_409_CONFLICT, "This employee role cannot be restored from this page")
        active_account = await db.scalar(
            select(User.id).where(User.employee_id == employee.id, User.role != "disabled")
        )
        if active_account:
            raise HTTPException(status.HTTP_409_CONFLICT, "An active account is already linked to this employee")
        email_account = (
            await db.scalar(select(User.id).where(func.lower(User.email) == (employee.email or "").lower()))
            if employee.email
            else None
        )
        if email_account:
            raise HTTPException(status.HTTP_409_CONFLICT, "This email is linked to another account")
        employee.is_active = True
        employee.termination_date = None
        db.add(
            User(
                id=f"USR-{uuid4().hex[:12].upper()}",
                username=employee.id,
                email=employee.email,
                password_hash=hash_password(secrets.token_urlsafe(48)),
                role=employee.role,
                employee_id=employee.id,
            )
        )
        await db.commit()
        await db.refresh(employee)
    return employee
