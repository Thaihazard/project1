"""Add ML profile fields, employment dates, dependents, and payslip snapshots."""

from alembic import op
import sqlalchemy as sa


revision = "0008_emp_ml_payroll_snap"
down_revision = "0007_comp_ai_history"
branch_labels = None
depends_on = None


def _inspector():
    return sa.inspect(op.get_bind())


EMPLOYEE_NEW_COLUMNS: list[tuple[str, sa.Column]] = [
    ("hire_date", sa.Column("hire_date", sa.Date(), nullable=True)),
    ("termination_date", sa.Column("termination_date", sa.Date(), nullable=True)),
    ("dependents_count", sa.Column("dependents_count", sa.Integer(), nullable=False, server_default="0")),
    ("age", sa.Column("age", sa.Float(), nullable=True)),
    ("gender", sa.Column("gender", sa.String(length=40), nullable=True)),
    ("education_level", sa.Column("education_level", sa.String(length=80), nullable=True)),
    ("job_family", sa.Column("job_family", sa.String(length=120), nullable=True)),
    ("seniority_level", sa.Column("seniority_level", sa.Integer(), nullable=True)),
    ("sim_avg_hours_per_week", sa.Column("sim_avg_hours_per_week", sa.Float(), nullable=True)),
    ("sim_projects_completed", sa.Column("sim_projects_completed", sa.Float(), nullable=True)),
    ("sim_years_at_company", sa.Column("sim_years_at_company", sa.Float(), nullable=True)),
    ("sim_num_job_changes", sa.Column("sim_num_job_changes", sa.Integer(), nullable=True)),
    ("sim_employment_type", sa.Column("sim_employment_type", sa.String(length=80), nullable=True)),
    ("sim_work_mode", sa.Column("sim_work_mode", sa.String(length=80), nullable=True)),
    ("sim_absence_days_per_month", sa.Column("sim_absence_days_per_month", sa.Float(), nullable=True)),
    ("sim_location_cost_level", sa.Column("sim_location_cost_level", sa.Integer(), nullable=True)),
    ("sim_company_size", sa.Column("sim_company_size", sa.String(length=80), nullable=True)),
    ("sim_industry", sa.Column("sim_industry", sa.String(length=120), nullable=True)),
]

PAYSLIP_NEW_COLUMNS: list[tuple[str, sa.Column]] = [
    ("insurance_breakdown", sa.Column("insurance_breakdown", sa.JSON(), nullable=False, server_default="[]")),
    ("standard_working_days", sa.Column("standard_working_days", sa.Float(), nullable=True)),
    ("actual_working_days", sa.Column("actual_working_days", sa.Float(), nullable=True)),
    ("unpaid_leave_days", sa.Column("unpaid_leave_days", sa.Float(), nullable=False, server_default="0")),
    ("overtime_hours", sa.Column("overtime_hours", sa.Float(), nullable=False, server_default="0")),
    ("taxable_income", sa.Column("taxable_income", sa.BigInteger(), nullable=False, server_default="0")),
    ("employee_name_snapshot", sa.Column("employee_name_snapshot", sa.String(length=160), nullable=True)),
    ("department_snapshot", sa.Column("department_snapshot", sa.String(length=120), nullable=True)),
    ("title_snapshot", sa.Column("title_snapshot", sa.String(length=160), nullable=True)),
    ("level_snapshot", sa.Column("level_snapshot", sa.String(length=40), nullable=True)),
    ("employee_active_snapshot", sa.Column("employee_active_snapshot", sa.Boolean(), nullable=True)),
]


def upgrade() -> None:
    bind = op.get_bind()
    inspector = _inspector()

    employee_cols = {col["name"] for col in inspector.get_columns("employees")}
    for name, column in EMPLOYEE_NEW_COLUMNS:
        if name not in employee_cols:
            op.add_column("employees", column)

    payslip_cols = {col["name"] for col in inspector.get_columns("pay_slips")}
    for name, column in PAYSLIP_NEW_COLUMNS:
        if name not in payslip_cols:
            op.add_column("pay_slips", column)

    # Backfill hire_date for existing employees and snapshots for existing payslips
    employees = sa.table(
        "employees",
        sa.column("id", sa.String),
        sa.column("full_name", sa.String),
        sa.column("department", sa.String),
        sa.column("title", sa.String),
        sa.column("level", sa.String),
        sa.column("is_active", sa.Boolean),
        sa.column("hire_date", sa.Date),
    )
    pay_slips = sa.table(
        "pay_slips",
        sa.column("id", sa.String),
        sa.column("employee_id", sa.String),
        sa.column("employee_name_snapshot", sa.String),
        sa.column("department_snapshot", sa.String),
        sa.column("title_snapshot", sa.String),
        sa.column("level_snapshot", sa.String),
        sa.column("employee_active_snapshot", sa.Boolean),
    )
    bind.execute(
        employees.update().where(employees.c.hire_date.is_(None)).values(hire_date=sa.func.current_date())
    )
    rows = bind.execute(
        sa.select(
            pay_slips.c.id,
            employees.c.full_name,
            employees.c.department,
            employees.c.title,
            employees.c.level,
            employees.c.is_active,
        ).select_from(
            pay_slips.join(employees, pay_slips.c.employee_id == employees.c.id)
        ).where(pay_slips.c.employee_name_snapshot.is_(None))
    ).all()
    for slip_id, full_name, dept, title, level, is_active in rows:
        bind.execute(
            pay_slips.update().where(pay_slips.c.id == slip_id).values(
                employee_name_snapshot=full_name,
                department_snapshot=dept,
                title_snapshot=title,
                level_snapshot=level,
                employee_active_snapshot=is_active,
            )
        )


def downgrade() -> None:
    inspector = _inspector()
    payslip_cols = {col["name"] for col in inspector.get_columns("pay_slips")}
    for name, _ in reversed(PAYSLIP_NEW_COLUMNS):
        if name in payslip_cols:
            op.drop_column("pay_slips", name)

    employee_cols = {col["name"] for col in inspector.get_columns("employees")}
    for name, _ in reversed(EMPLOYEE_NEW_COLUMNS):
        if name in employee_cols:
            op.drop_column("employees", name)
