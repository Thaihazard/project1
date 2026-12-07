from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.departments import manager_team_filter
from app.models.employee import Employee


async def list_employees(db: AsyncSession, manager_id: str | None = None) -> list[Employee]:
    statement = select(Employee).order_by(Employee.full_name)
    if manager_id:
        manager = await db.get(Employee, manager_id)
        if manager is None:
            return []
        statement = statement.where(manager_team_filter(manager), Employee.is_active.is_(True))
    result = await db.scalars(statement)
    return list(result)


async def get_employee(db: AsyncSession, employee_id: str) -> Employee | None:
    return await db.get(Employee, employee_id)
