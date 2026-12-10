from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.attendance import AttendanceRecord


async def list_employee_attendance(
    db: AsyncSession,
    employee_id: str,
    *,
    start_date: date | None = None,
    end_date: date | None = None,
    status: str | None = None,
) -> list[AttendanceRecord]:
    statement = select(AttendanceRecord).where(AttendanceRecord.employee_id == employee_id)
    if start_date is not None:
        statement = statement.where(AttendanceRecord.attendance_date >= start_date)
    if end_date is not None:
        statement = statement.where(AttendanceRecord.attendance_date <= end_date)
    if status:
        statement = statement.where(AttendanceRecord.status == status)
    rows = await db.scalars(statement.order_by(AttendanceRecord.attendance_date.desc()))
    return list(rows)
