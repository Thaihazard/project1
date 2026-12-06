from datetime import date, datetime, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_roles
from app.core.database import get_db
from app.crud.crud_attendance import list_employee_attendance
from app.models.attendance import AttendanceRecord
from app.models.employee import Employee
from app.models.user import User
from app.schemas.attendance import AttendanceOut

router = APIRouter(prefix="/attendance", tags=["attendance"])
VIETNAM_TZ = ZoneInfo("Asia/Ho_Chi_Minh")


@router.get("/me", response_model=list[AttendanceOut])
async def my_attendance(
    start_date: date | None = Query(default=None, alias="startDate"),
    end_date: date | None = Query(default=None, alias="endDate"),
    attendance_status: str | None = Query(default=None, alias="status"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[AttendanceOut]:
    if not user.employee_id:
        return []
    return await list_employee_attendance(
        db,
        user.employee_id,
        start_date=start_date,
        end_date=end_date,
        status=attendance_status,
    )


@router.post("/check-in", response_model=AttendanceOut, status_code=status.HTTP_201_CREATED)
async def check_in(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)) -> AttendanceOut:
    if not user.employee_id:
        raise HTTPException(status.HTTP_409_CONFLICT, "No employee profile is linked to this account")
    now = datetime.now(timezone.utc)
    today = now.astimezone(VIETNAM_TZ).date()
    existing = await db.scalar(select(AttendanceRecord).where(AttendanceRecord.employee_id == user.employee_id, AttendanceRecord.attendance_date == today))
    if existing:
        raise HTTPException(status.HTTP_409_CONFLICT, "Attendance has already been checked in today")
    record = AttendanceRecord(id=str(uuid4()), employee_id=user.employee_id, attendance_date=today, check_in=now, status="present")
    db.add(record)
    await db.commit()
    await db.refresh(record)
    return record


@router.post("/check-out", response_model=AttendanceOut)
async def check_out(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)) -> AttendanceOut:
    if not user.employee_id:
        raise HTTPException(status.HTTP_409_CONFLICT, "No employee profile is linked to this account")
    now = datetime.now(timezone.utc)
    today = now.astimezone(VIETNAM_TZ).date()
    record = await db.scalar(select(AttendanceRecord).where(
        AttendanceRecord.employee_id == user.employee_id,
        AttendanceRecord.attendance_date == today,
    ))
    if record is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Check in before checking out")
    if record.check_out is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Attendance has already been checked out today")
    record.check_out = now
    await db.commit()
    await db.refresh(record)
    return record


@router.get("/team", response_model=list[AttendanceOut])
async def team_attendance(
    start_date: date | None = Query(default=None, alias="startDate"),
    end_date: date | None = Query(default=None, alias="endDate"),
    attendance_status: str | None = Query(default=None, alias="status"),
    employee_id: str | None = Query(default=None, alias="employeeId"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("manager", "hr")),
) -> list[AttendanceOut]:
    statement = select(AttendanceRecord, Employee).join(Employee, Employee.id == AttendanceRecord.employee_id)
    if user.role == "manager":
        statement = statement.where(Employee.manager_id == user.employee_id)
    if start_date is not None:
        statement = statement.where(AttendanceRecord.attendance_date >= start_date)
    if end_date is not None:
        statement = statement.where(AttendanceRecord.attendance_date <= end_date)
    if attendance_status:
        statement = statement.where(AttendanceRecord.status == attendance_status)
    if employee_id:
        statement = statement.where(AttendanceRecord.employee_id == employee_id)
    rows = await db.execute(statement.order_by(AttendanceRecord.attendance_date.desc(), Employee.full_name))
    return [
        AttendanceOut(
            id=record.id,
            employee_id=employee.id,
            employee_name=employee.full_name,
            attendance_date=record.attendance_date,
            check_in=record.check_in,
            check_out=record.check_out,
            status=record.status,
        )
        for record, employee in rows
    ]
