from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_roles
from app.core.database import get_db
from app.core.departments import manager_team_filter
from app.crud.crud_attendance import list_employee_attendance
from app.models.attendance import AttendanceRecord
from app.models.employee import Employee
from app.models.user import User
from app.schemas.attendance import AttendanceOut, ServerTimeOut, to_vn_datetime

router = APIRouter(prefix="/attendance", tags=["attendance"])
VIETNAM_TZ = timezone(timedelta(hours=7))


def _to_attendance_out(record: AttendanceRecord, employee: Employee | None = None) -> AttendanceOut:
    check_in_vn = to_vn_datetime(record.check_in)
    check_out_vn = to_vn_datetime(record.check_out) if record.check_out else None
    worked_hours: float | None = None
    if check_out_vn is not None:
        diff_hours = (check_out_vn - check_in_vn).total_seconds() / 3600.0
        if diff_hours > 0:
            worked_hours = round(diff_hours, 2)
    return AttendanceOut(
        id=record.id,
        employee_id=employee.id if employee else record.employee_id,
        employee_name=employee.full_name if employee else None,
        department=employee.department if employee else None,
        attendance_date=record.attendance_date,
        attendance_date_display=record.attendance_date.strftime("%d/%m/%Y"),
        check_in=check_in_vn,
        check_in_display=check_in_vn.strftime("%H:%M"),
        check_out=check_out_vn,
        check_out_display=check_out_vn.strftime("%H:%M") if check_out_vn else None,
        worked_hours=worked_hours,
        timezone="Asia/Ho_Chi_Minh",
        status=record.status,
    )


@router.get("/server-time", response_model=ServerTimeOut)
async def get_server_time(_: User = Depends(get_current_user)) -> ServerTimeOut:
    now_vn = datetime.now(timezone.utc).astimezone(VIETNAM_TZ)
    return ServerTimeOut(
        server_date=now_vn.date(),
        server_time=now_vn.strftime("%H:%M"),
        timezone="Asia/Ho_Chi_Minh",
    )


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
    employee = await db.get(Employee, user.employee_id)
    rows = await list_employee_attendance(
        db,
        user.employee_id,
        start_date=start_date,
        end_date=end_date,
        status=attendance_status,
    )
    return [_to_attendance_out(r, employee) for r in rows]


@router.post("/check-in", response_model=AttendanceOut, status_code=status.HTTP_201_CREATED)
async def check_in(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)) -> AttendanceOut:
    if not user.employee_id:
        raise HTTPException(status.HTTP_409_CONFLICT, "No employee profile is linked to this account")
    now = datetime.now(timezone.utc)
    now_vn = now.astimezone(VIETNAM_TZ)
    today = now_vn.date()
    existing = await db.scalar(
        select(AttendanceRecord).where(
            AttendanceRecord.employee_id == user.employee_id,
            AttendanceRecord.attendance_date == today,
        )
    )
    if existing:
        raise HTTPException(status.HTTP_409_CONFLICT, "Attendance has already been checked in today")
    att_status = "late" if (now_vn.hour > 9 or (now_vn.hour == 9 and now_vn.minute > 0)) else "present"
    record = AttendanceRecord(
        id=str(uuid4()),
        employee_id=user.employee_id,
        attendance_date=today,
        check_in=now,
        status=att_status,
    )
    db.add(record)
    await db.commit()
    await db.refresh(record)
    employee = await db.get(Employee, user.employee_id)
    return _to_attendance_out(record, employee)


@router.post("/check-out", response_model=AttendanceOut)
async def check_out(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)) -> AttendanceOut:
    if not user.employee_id:
        raise HTTPException(status.HTTP_409_CONFLICT, "No employee profile is linked to this account")
    now = datetime.now(timezone.utc)
    today = now.astimezone(VIETNAM_TZ).date()
    record = await db.scalar(
        select(AttendanceRecord).where(
            AttendanceRecord.employee_id == user.employee_id,
            AttendanceRecord.attendance_date == today,
        )
    )
    if record is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Check in before checking out")
    if record.check_out is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Attendance has already been checked out today")
    record.check_out = now
    await db.commit()
    await db.refresh(record)
    employee = await db.get(Employee, user.employee_id)
    return _to_attendance_out(record, employee)


@router.get("/team", response_model=list[AttendanceOut])
async def team_attendance(
    start_date: date | None = Query(default=None, alias="startDate"),
    end_date: date | None = Query(default=None, alias="endDate"),
    attendance_status: str | None = Query(default=None, alias="status"),
    employee_id: str | None = Query(default=None, alias="employeeId"),
    department: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("manager", "hr")),
) -> list[AttendanceOut]:
    statement = select(AttendanceRecord, Employee).join(Employee, Employee.id == AttendanceRecord.employee_id)
    if user.role == "manager":
        manager = await db.get(Employee, user.employee_id) if user.employee_id else None
        if manager is None:
            return []
        statement = statement.where(manager_team_filter(manager))
    elif department:
        statement = statement.where(Employee.department == department)
    if start_date is not None:
        statement = statement.where(AttendanceRecord.attendance_date >= start_date)
    if end_date is not None:
        statement = statement.where(AttendanceRecord.attendance_date <= end_date)
    if attendance_status:
        statement = statement.where(AttendanceRecord.status == attendance_status)
    if employee_id:
        statement = statement.where(AttendanceRecord.employee_id == employee_id)
    rows = await db.execute(statement.order_by(AttendanceRecord.attendance_date.desc(), Employee.full_name))
    return [_to_attendance_out(record, employee) for record, employee in rows]
