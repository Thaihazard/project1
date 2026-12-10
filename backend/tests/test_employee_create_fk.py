"""Verify Employee -> User -> CompensationHistory insert order with strict Foreign Keys enabled."""
from datetime import date

from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session

from app.models import Base, Employee, EmployeeCompensationHistory, User


def test_employee_user_comp_history_strict_fk_flush_order() -> None:
    engine = create_engine("sqlite:///:memory:")

    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(engine)

    with Session(engine) as db:
        hr = User(
            id="USR-HR-TEST",
            username="hr",
            email="hr@comphub.local",
            password_hash="pbkdf2_sha256$00$00",
            role="hr",
            employee_id=None,
        )
        db.add(hr)
        db.commit()

        emp = Employee(
            id="EMP-FK-001",
            full_name="Nguyen FK Test",
            email="fk.test@comphub.local",
            title="Software Engineer",
            department="Engineering",
            level="Mid",
            role="employee",
            base_salary=25_000_000,
            hire_date=date(2026, 12, 1),
        )
        acc = User(
            id="USR-FK-001",
            username="EMP-FK-001",
            email="fk.test@comphub.local",
            password_hash="pbkdf2_sha256$00$00",
            role="employee",
            employee_id="EMP-FK-001",
        )
        hist = EmployeeCompensationHistory(
            id="CH-FK-001",
            employee_id="EMP-FK-001",
            base_salary=25_000_000,
            effective_from=date(2026, 12, 1),
            change_reason="Initial salary on employee creation",
            changed_by=hr.id,
        )

        # Mirrors exact flush sequence in create_employee / import_employees
        db.add(emp)
        db.flush()
        db.add(acc)
        db.flush()
        db.add(hist)
        db.commit()

        assert db.get(Employee, "EMP-FK-001") is not None
        assert db.get(User, "USR-FK-001") is not None
        assert db.get(EmployeeCompensationHistory, "CH-FK-001") is not None
