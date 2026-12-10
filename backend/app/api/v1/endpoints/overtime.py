from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_roles
from app.core.database import get_db
from app.core.departments import is_employee_in_manager_team, manager_team_filter
from app.models.employee import Employee
from app.models.overtime import OvertimeRequest
from app.models.user import User
from app.schemas.overtime import OvertimeCreate, OvertimeDecision, OvertimeOut

router = APIRouter(prefix="/overtime", tags=["overtime"])


def to_out(item: OvertimeRequest, employee: Employee) -> OvertimeOut:
    duration = (datetime.combine(item.work_date, item.end_time) - datetime.combine(item.work_date, item.start_time)).total_seconds() / 3600
    return OvertimeOut(
        id=item.id,
        employee_id=item.employee_id,
        employee_name=employee.full_name,
        department=employee.department,
        work_date=item.work_date,
        start_time=item.start_time,
        end_time=item.end_time,
        hours=round(duration, 2),
        reason=item.reason,
        status=item.status,
        reviewer_id=item.reviewer_id,
        decided_at=item.decided_at,
    )


@router.get("/me", response_model=list[OvertimeOut])
async def my_overtime(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)) -> list[OvertimeOut]:
    if not user.employee_id:
        return []
    rows = await db.execute(
        select(OvertimeRequest, Employee)
        .join(Employee)
        .where(OvertimeRequest.employee_id == user.employee_id)
        .order_by(OvertimeRequest.work_date.desc())
    )
    return [to_out(item, employee) for item, employee in rows]


@router.post("/requests", response_model=OvertimeOut, status_code=status.HTTP_201_CREATED)
async def create_overtime(payload: OvertimeCreate, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)) -> OvertimeOut:
    if user.role != "employee" or not user.employee_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only employees can submit overtime requests")
    item = OvertimeRequest(
        id=str(uuid4()),
        employee_id=user.employee_id,
        work_date=payload.work_date,
        start_time=payload.start_time,
        end_time=payload.end_time,
        reason=payload.reason,
        status="pending",
    )
    db.add(item)
    await db.commit()
    await db.refresh(item)
    employee = await db.get(Employee, user.employee_id)
    return to_out(item, employee)


@router.get("/requests", response_model=list[OvertimeOut])
async def team_overtime(
    department: str | None = Query(default=None),
    req_status: str | None = Query(default=None, alias="status"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("manager", "hr")),
) -> list[OvertimeOut]:
    statement = select(OvertimeRequest, Employee).join(Employee)
    if user.role == "manager":
        manager = await db.get(Employee, user.employee_id) if user.employee_id else None
        if manager is None:
            return []
        statement = statement.where(manager_team_filter(manager))
    elif department:
        statement = statement.where(Employee.department == department)
    if req_status:
        statement = statement.where(OvertimeRequest.status == req_status)
    rows = await db.execute(statement.order_by(OvertimeRequest.work_date.desc()))
    return [to_out(item, employee) for item, employee in rows]


@router.patch("/requests/{request_id}/decision", response_model=OvertimeOut)
async def decide_overtime(
    request_id: str,
    payload: OvertimeDecision,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("manager")),
) -> OvertimeOut:
    item = await db.get(OvertimeRequest, request_id)
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Overtime request not found")
    employee = await db.get(Employee, item.employee_id)
    manager = await db.get(Employee, user.employee_id) if user.employee_id else None
    if manager is None or employee is None or not is_employee_in_manager_team(employee, manager):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Bạn chỉ có thể duyệt OT cho nhân viên thuộc phòng ban mình quản lý")
    if item.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, "Overtime request has already been reviewed")
    item.status = payload.decision
    item.reviewer_id = user.id
    item.decided_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(item)
    return to_out(item, employee)
