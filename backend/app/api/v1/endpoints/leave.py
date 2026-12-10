from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_roles
from app.core.database import get_db
from app.core.departments import is_employee_in_manager_team, manager_team_filter
from app.models.employee import Employee
from app.models.leave import LeaveRequest
from app.models.user import User
from app.schemas.leave import LeaveCreate, LeaveDecision, LeaveOut
from app.services.leave_service import validate_leave_period

router = APIRouter(prefix="/leave", tags=["leave"])


def leave_out(item: LeaveRequest, employee: Employee | None = None) -> LeaveOut:
    return LeaveOut(
        id=item.id,
        employee_id=item.employee_id,
        employee_name=employee.full_name if employee else None,
        department=employee.department if employee else None,
        leave_type=item.leave_type,
        start_date=item.start_date,
        end_date=item.end_date,
        reason=item.reason,
        status=item.status,
        leave_days=validate_leave_period(item.start_date, item.end_date),
    )


@router.get("/me", response_model=list[LeaveOut])
async def my_leave_requests(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)) -> list[LeaveOut]:
    if not user.employee_id:
        return []
    employee = await db.get(Employee, user.employee_id)
    rows = await db.scalars(
        select(LeaveRequest).where(LeaveRequest.employee_id == user.employee_id).order_by(LeaveRequest.start_date.desc())
    )
    return [leave_out(item, employee) for item in rows]


@router.post("/requests", response_model=LeaveOut, status_code=status.HTTP_201_CREATED)
async def create_leave_request(payload: LeaveCreate, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)) -> LeaveOut:
    if user.role != "employee" or not user.employee_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only employees can submit leave requests")
    item = LeaveRequest(
        id=str(uuid4()),
        employee_id=user.employee_id,
        leave_type=payload.leave_type,
        start_date=payload.start_date,
        end_date=payload.end_date,
        reason=payload.reason,
        status="pending",
    )
    db.add(item)
    await db.commit()
    await db.refresh(item)
    employee = await db.get(Employee, user.employee_id)
    return leave_out(item, employee)


@router.get("/requests", response_model=list[LeaveOut])
async def team_leave_requests(
    department: str | None = Query(default=None),
    req_status: str | None = Query(default=None, alias="status"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("manager", "hr")),
) -> list[LeaveOut]:
    statement = select(LeaveRequest, Employee).join(Employee, Employee.id == LeaveRequest.employee_id)
    if user.role == "manager":
        manager = await db.get(Employee, user.employee_id) if user.employee_id else None
        if manager is None:
            return []
        statement = statement.where(manager_team_filter(manager))
    elif department:
        statement = statement.where(Employee.department == department)
    if req_status:
        statement = statement.where(LeaveRequest.status == req_status)
    rows = await db.execute(statement.order_by(LeaveRequest.start_date.desc()))
    return [leave_out(item, emp) for item, emp in rows]


@router.patch("/requests/{request_id}/decision", response_model=LeaveOut)
async def decide_leave(
    request_id: str,
    payload: LeaveDecision,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("manager")),
) -> LeaveOut:
    item = await db.get(LeaveRequest, request_id)
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Leave request not found")
    employee = await db.get(Employee, item.employee_id)
    manager = await db.get(Employee, user.employee_id) if user.employee_id else None
    if manager is None or employee is None or not is_employee_in_manager_team(employee, manager):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Bạn chỉ có thể duyệt đơn nghỉ của nhân viên thuộc phòng ban mình quản lý")
    if item.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, "Leave request has already been reviewed")
    item.status = payload.decision
    item.reviewer_id = user.id
    await db.commit()
    await db.refresh(item)
    return leave_out(item, employee)
