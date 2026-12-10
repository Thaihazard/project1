import csv
import io
from datetime import date, datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_roles
from app.core.config import settings
from app.core.database import get_db
from app.core.departments import is_employee_in_manager_team, manager_team_filter
from app.crud.crud_payroll import get_employee_latest_slip, get_pay_slip, list_pay_periods, list_pay_slips
from app.models.ai_prediction import AIPrediction
from app.models.benefit import BenefitEnrollment, BenefitOffering
from app.models.employee import Employee
from app.models.leave import LeaveRequest
from app.models.overtime import OvertimeRequest
from app.models.payroll import PayPeriod, PaySlip
from app.models.payroll_proposal import PayrollProposal
from app.models.user import User
from app.schemas.payroll import (
    CalculatePayrollRequest,
    MyCompensationOut,
    PayPeriodCreate,
    PayPeriodOut,
    PaySlipOut,
    PaySlipUpdate,
    PayrollProposalCreate,
    PayrollProposalDecision,
    PayrollProposalOut,
    SyncPayrollToMLResult,
)
from app.services.ai_engine import salary_prediction_service
from app.services.employee_level import compute_years_at_company
from app.services.payroll_calculator import (
    MEAL_ALLOWANCE_EXEMPT_CAP,
    count_business_days,
    count_overlap_business_days,
    recalculate_slip,
)
from app.utils.xlsx import build_xlsx

router = APIRouter(prefix="/payroll", tags=["payroll"])

EDUCATION_ORDINAL_MAP = {
    "high school": 0,
    "bachelor's": 1,
    "bachelor's degree": 1,
    "master's": 2,
    "master's degree": 2,
    "phd": 3,
    "ph.d.": 3,
}

LEVEL_TO_SENIORITY_MAP = {
    "fresher": 1,
    "junior": 2,
    "mid": 3,
    "senior": 4,
    "lead": 5,
}

ML_TRAINING_CSV_COLUMNS = [
    "Age",
    "Gender",
    "Education Level",
    "Job Title",
    "Years of Experience",
    "Education_Ordinal",
    "Career_Start_Age",
    "Seniority_Level",
    "Job_Family",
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
    "Salary",
]


def proposal_out(proposal: PayrollProposal, employee: Employee) -> PayrollProposalOut:
    return PayrollProposalOut(
        id=proposal.id,
        employee_id=employee.id,
        employee_name=employee.full_name,
        department=employee.department,
        pay_period_id=proposal.pay_period_id,
        proposed_change_percent=proposal.proposed_change_percent,
        proposed_change_amount=proposal.proposed_change_amount,
        current_salary=proposal.current_salary,
        proposed_salary=proposal.proposed_salary,
        prediction_id=proposal.prediction_id,
        reason=proposal.reason,
        status=proposal.status,
        decided_at=proposal.decided_at,
        decision_note=proposal.decision_note,
    )


@router.get("/proposals", response_model=list[PayrollProposalOut])
async def payroll_proposals(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("manager", "hr")),
) -> list[PayrollProposalOut]:
    stmt = select(PayrollProposal, Employee).join(Employee)
    if user.role == "manager":
        manager = await db.get(Employee, user.employee_id) if user.employee_id else None
        if manager is None:
            return []
        stmt = stmt.where(manager_team_filter(manager))
    rows = await db.execute(stmt.order_by(PayrollProposal.id.desc()))
    return [proposal_out(proposal, employee) for proposal, employee in rows]


@router.post("/proposals", response_model=PayrollProposalOut, status_code=status.HTTP_201_CREATED)
async def create_payroll_proposal(
    payload: PayrollProposalCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("manager", "hr")),
) -> PayrollProposalOut:
    employee = await db.get(Employee, payload.employee_id)
    if employee is None or not employee.is_active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy nhân viên đang làm việc")
    if user.role == "manager":
        manager = await db.get(Employee, user.employee_id) if user.employee_id else None
        if manager is None or not is_employee_in_manager_team(employee, manager):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Bạn chỉ có thể đề xuất lương cho nhân viên thuộc phòng ban mình quản lý")

    period_id = payload.pay_period_id
    if period_id:
        period = await db.get(PayPeriod, period_id)
        if period is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Kỳ lương không tồn tại")
    else:
        periods = await list_pay_periods(db)
        if not periods:
            raise HTTPException(status.HTTP_409_CONFLICT, "Chưa có kỳ lương nào trong hệ thống")
        period = periods[0]

    latest_pred = await db.scalar(
        select(AIPrediction)
        .where(AIPrediction.employee_id == employee.id)
        .order_by(AIPrediction.created_at.desc())
        .limit(1)
    )
    current_salary = int(employee.base_salary or 0)
    change_amount = int(round(current_salary * (payload.proposed_change_percent / 100.0)))
    proposed_salary = max(0, current_salary + change_amount)

    proposal = PayrollProposal(
        id=f"PROP-{uuid4().hex[:10].upper()}",
        employee_id=employee.id,
        pay_period_id=period.id,
        prediction_id=latest_pred.id if latest_pred else None,
        current_salary=current_salary,
        proposed_salary=proposed_salary,
        proposed_change_percent=round(float(payload.proposed_change_percent), 2),
        proposed_change_amount=change_amount,
        reason=payload.reason.strip(),
        status="pending",
    )
    db.add(proposal)
    await db.commit()
    await db.refresh(proposal)
    return proposal_out(proposal, employee)


@router.post("/proposals/{proposal_id}/decision", response_model=PayrollProposalOut)
async def decide_payroll_proposal(
    proposal_id: str,
    payload: PayrollProposalDecision,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("hr")),
) -> PayrollProposalOut:
    proposal = await db.get(PayrollProposal, proposal_id)
    if proposal is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Payroll proposal not found")
    if proposal.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, "Proposal has already been reviewed")
    proposal.status = payload.decision
    proposal.reviewer_id = user.id
    proposal.decided_at = datetime.now(timezone.utc)
    proposal.decision_note = payload.decision_note
    await db.commit()
    await db.refresh(proposal)
    employee = await db.get(Employee, proposal.employee_id)
    return proposal_out(proposal, employee)


def to_output(row: tuple[PaySlip, Employee, PayPeriod]) -> PaySlipOut:
    slip, employee, period = row
    # Prefer historical snapshot values so approved periods remain accurate even after offboarding/transfer.
    return PaySlipOut(
        id=slip.id,
        employee_id=employee.id,
        employee_name=slip.employee_name_snapshot or employee.full_name,
        department=slip.department_snapshot or employee.department,
        title=slip.title_snapshot or employee.title,
        level=slip.level_snapshot or employee.level,
        employee_active=slip.employee_active_snapshot if slip.employee_active_snapshot is not None else employee.is_active,
        pay_period_id=period.id,
        pay_period_name=period.name,
        base_salary=slip.base_salary,
        allowances=slip.allowances,
        bonus=slip.bonus,
        overtime_pay=slip.overtime_pay,
        gross_salary=slip.gross_salary,
        tax_deduction=slip.tax_deduction,
        insurance_deduction=slip.insurance_deduction,
        other_deductions=slip.other_deductions,
        taxable_income=slip.taxable_income or 0,
        tax_breakdown=slip.tax_breakdown or [],
        insurance_breakdown=slip.insurance_breakdown or [],
        standard_working_days=slip.standard_working_days,
        actual_working_days=slip.actual_working_days,
        unpaid_leave_days=slip.unpaid_leave_days or 0.0,
        overtime_hours=slip.overtime_hours or 0.0,
        net_salary=slip.net_salary,
        status=slip.status,
        issue_date=slip.issue_date,
    )


@router.get("/periods", response_model=list[PayPeriodOut])
async def get_pay_periods(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("manager", "hr")),
) -> list[PayPeriodOut]:
    return await list_pay_periods(db)


@router.post("/periods", response_model=PayPeriodOut, status_code=status.HTTP_201_CREATED)
async def create_pay_period(
    payload: PayPeriodCreate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("hr")),
) -> PayPeriodOut:
    period_id = (payload.id or payload.start_date.strftime("%Y-%m")).strip()
    if await db.get(PayPeriod, period_id):
        raise HTTPException(status.HTTP_409_CONFLICT, f"Kỳ lương '{period_id}' đã tồn tại")
    period = PayPeriod(
        id=period_id,
        name=payload.name.strip(),
        start_date=payload.start_date,
        end_date=payload.end_date,
        status="draft",
    )
    db.add(period)
    await db.commit()
    await db.refresh(period)
    return period


@router.get("/payslips", response_model=list[PaySlipOut])
async def payslips(
    pay_period_id: str | None = Query(default=None, alias="payPeriodId"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("manager", "hr")),
) -> list[PaySlipOut]:
    return [to_output(row) for row in await list_pay_slips(db, pay_period_id, user.employee_id if user.role == "manager" else None)]


@router.patch("/payslips/{pay_slip_id}", response_model=PaySlipOut)
async def update_draft_payslip(
    pay_slip_id: str,
    payload: PaySlipUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("hr")),
) -> PaySlipOut:
    row = await get_pay_slip(db, pay_slip_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Payslip not found")
    slip, employee, period = row
    if slip.status == "approved" or period.status == "approved":
        raise HTTPException(status.HTTP_409_CONFLICT, "Không thể chỉnh sửa phiếu lương đã duyệt")
    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        if value is not None:
            setattr(slip, field, value)
    recalculate_slip(slip, dependents_count=employee.dependents_count)
    await db.commit()
    await db.refresh(slip)
    return to_output((slip, employee, period))


@router.get("/me/payslips/latest", response_model=PaySlipOut)
async def my_latest_payslip(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("employee", "manager", "hr")),
) -> PaySlipOut:
    if not user.employee_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No employee profile is linked to this account")
    row = await get_employee_latest_slip(db, user.employee_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No payslip found")
    return to_output(row)


@router.get("/me/compensation", response_model=MyCompensationOut)
async def my_compensation(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("employee", "manager", "hr")),
) -> MyCompensationOut:
    if not user.employee_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No employee profile is linked to this account")
    employee = await db.get(Employee, user.employee_id)
    if employee is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee profile not found")
    latest = await get_employee_latest_slip(db, employee.id)
    return MyCompensationOut(
        employee_id=employee.id,
        employee_name=employee.full_name,
        department=employee.department,
        title=employee.title,
        base_salary=employee.base_salary,
        latest_payslip=to_output(latest) if latest else None,
    )


@router.get("/me/payslips/{pay_slip_id}", response_model=PaySlipOut)
async def my_payslip(
    pay_slip_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("employee", "manager", "hr")),
) -> PaySlipOut:
    row = await get_pay_slip(db, pay_slip_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Payslip not found")
    if user.role == "employee" and row[0].employee_id != user.employee_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Payslip not found")
    if user.role == "manager" and row[0].employee_id != user.employee_id:
        manager = await db.get(Employee, user.employee_id) if user.employee_id else None
        if manager is None or not is_employee_in_manager_team(row[1], manager):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Payslip not found")
    return to_output(row)


def _is_employee_eligible_for_period(employee: Employee, period: PayPeriod) -> bool:
    """Include active employees hired by period end AND terminated employees who worked part of the period."""
    if employee.hire_date and employee.hire_date > period.end_date:
        return False
    if employee.termination_date is not None:
        return employee.termination_date >= period.start_date
    return bool(employee.is_active)


@router.post("/calculate", response_model=list[PaySlipOut])
async def calculate_payroll(
    payload: CalculatePayrollRequest,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("hr")),
) -> list[PaySlipOut]:
    pay_period_id = payload.pay_period_id
    period = await db.get(PayPeriod, pay_period_id)
    if period is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Pay period not found")
    if period.status == "approved":
        raise HTTPException(status.HTTP_409_CONFLICT, "This payroll period is already approved and cannot be recalculated")

    existing_rows = await list_pay_slips(db, pay_period_id)
    slips_by_employee = {slip.employee_id: slip for slip, _, _ in existing_rows}

    all_employees = list(await db.scalars(select(Employee).order_by(Employee.full_name)))
    eligible_employees = [emp for emp in all_employees if _is_employee_eligible_for_period(emp, period)]
    eligible_ids = {emp.id for emp in eligible_employees}

    # Remove orphan draft slips belonging to employees who did not work in this period.
    for emp_id, slip in list(slips_by_employee.items()):
        if emp_id not in eligible_ids and slip.status == "draft":
            await db.delete(slip)
            del slips_by_employee[emp_id]

    standard_days = max(1, count_business_days(period.start_date, period.end_date))

    # Preload approved unpaid leave, approved overtime, and active allowance benefits for this period.
    unpaid_leaves = list(
        await db.scalars(
            select(LeaveRequest).where(
                LeaveRequest.status == "approved",
                LeaveRequest.leave_type == "unpaid",
                LeaveRequest.start_date <= period.end_date,
                LeaveRequest.end_date >= period.start_date,
            )
        )
    )
    approved_ot = list(
        await db.scalars(
            select(OvertimeRequest).where(
                OvertimeRequest.status == "approved",
                OvertimeRequest.work_date >= period.start_date,
                OvertimeRequest.work_date <= period.end_date,
            )
        )
    )
    benefit_rows = (
        await db.execute(
            select(BenefitEnrollment.employee_id, BenefitOffering)
            .join(BenefitOffering, BenefitOffering.id == BenefitEnrollment.benefit_id)
            .where(
                BenefitEnrollment.status == "active",
                BenefitOffering.is_active.is_(True),
                BenefitOffering.benefit_type == "allowance",
            )
        )
    ).all()

    leaves_by_emp: dict[str, list[LeaveRequest]] = {}
    for req in unpaid_leaves:
        leaves_by_emp.setdefault(req.employee_id, []).append(req)

    ot_by_emp: dict[str, list[OvertimeRequest]] = {}
    for req in approved_ot:
        ot_by_emp.setdefault(req.employee_id, []).append(req)

    allowances_by_emp: dict[str, tuple[int, int]] = {}
    for emp_id, offering in benefit_rows:
        total_allow, meal_exempt = allowances_by_emp.get(emp_id, (0, 0))
        amount = int(offering.employer_contribution or 0)
        total_allow += amount
        if "meal" in offering.id.lower() or "ăn" in offering.name.lower():
            meal_exempt += min(amount, MEAL_ALLOWANCE_EXEMPT_CAP)
        allowances_by_emp[emp_id] = (total_allow, meal_exempt)

    for employee in eligible_employees:
        slip = slips_by_employee.get(employee.id)
        if slip is not None and slip.status == "approved":
            continue

        active_start = max(period.start_date, employee.hire_date) if employee.hire_date else period.start_date
        active_end = min(period.end_date, employee.termination_date) if employee.termination_date else period.end_date
        active_business_days = count_business_days(active_start, active_end)

        unpaid_days = sum(
            count_overlap_business_days(active_start, active_end, req.start_date, req.end_date)
            for req in leaves_by_emp.get(employee.id, [])
        )
        actual_days = max(0, active_business_days - unpaid_days)
        prorated_base = round(employee.base_salary * (actual_days / standard_days))

        hourly_rate = employee.base_salary / (standard_days * 8.0)
        ot_hours_total = 0.0
        ot_pay_total = 0.0
        ot_exempt_total = 0.0
        for req in ot_by_emp.get(employee.id, []):
            start_dt = datetime.combine(req.work_date, req.start_time)
            end_dt = datetime.combine(req.work_date, req.end_time)
            hours = max(0.0, (end_dt - start_dt).total_seconds() / 3600.0)
            multiplier = 2.0 if req.work_date.weekday() >= 5 else 1.5
            ot_hours_total += hours
            ot_pay_total += hours * hourly_rate * multiplier
            ot_exempt_total += hours * hourly_rate * (multiplier - 1.0)

        benefit_allowance, meal_exempt = allowances_by_emp.get(employee.id, (0, 0))

        if slip is None:
            slip = PaySlip(
                id=f"PS-{uuid4().hex[:20].upper()}",
                employee_id=employee.id,
                pay_period_id=period.id,
                base_salary=prorated_base,
                allowances=benefit_allowance,
                bonus=0,
                overtime_pay=round(ot_pay_total),
                other_deductions=0,
                status="draft",
                issue_date=period.end_date,
            )
            db.add(slip)
        else:
            slip.base_salary = prorated_base
            if benefit_allowance > 0 and slip.allowances == 0:
                slip.allowances = benefit_allowance
            slip.overtime_pay = round(ot_pay_total)
            slip.issue_date = period.end_date

        slip.standard_working_days = float(standard_days)
        slip.actual_working_days = float(actual_days)
        slip.unpaid_leave_days = float(unpaid_days)
        slip.overtime_hours = round(ot_hours_total, 2)

        # Snapshot employee identity/org attributes at payroll calculation time
        slip.employee_name_snapshot = employee.full_name
        slip.department_snapshot = employee.department
        slip.title_snapshot = employee.title
        slip.level_snapshot = employee.level
        slip.employee_active_snapshot = bool(employee.is_active)

        recalculate_slip(
            slip,
            dependents_count=employee.dependents_count,
            meal_allowance_exempt=meal_exempt,
            overtime_exempt=round(ot_exempt_total),
            insurance_base=prorated_base,
        )
        slip.status = "draft"

    await db.commit()
    return [to_output(row) for row in await list_pay_slips(db, pay_period_id)]


@router.post("/periods/{pay_period_id}/approve", response_model=list[PaySlipOut])
async def approve_payroll_period(
    pay_period_id: str,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("hr")),
) -> list[PaySlipOut]:
    period = await db.get(PayPeriod, pay_period_id)
    if period is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Pay period not found")
    rows = await list_pay_slips(db, pay_period_id)
    drafts = [(slip, emp) for slip, emp, _ in rows if slip.status == "draft"]
    if not drafts:
        raise HTTPException(status.HTTP_409_CONFLICT, "No draft payslips are available for approval")
    for slip, emp in drafts:
        # Ensure historical snapshot is frozen upon approval
        slip.employee_name_snapshot = slip.employee_name_snapshot or emp.full_name
        slip.department_snapshot = slip.department_snapshot or emp.department
        slip.title_snapshot = slip.title_snapshot or emp.title
        slip.level_snapshot = slip.level_snapshot or emp.level
        if slip.employee_active_snapshot is None:
            slip.employee_active_snapshot = bool(emp.is_active)
        slip.status = "approved"
    period.status = "approved"
    await db.commit()
    return [to_output(row) for row in await list_pay_slips(db, pay_period_id)]


@router.get("/export")
async def export_payroll(
    pay_period_id: str = Query(alias="payPeriodId"),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("hr")),
) -> Response:
    rows = await list_pay_slips(db, pay_period_id)
    if not rows:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No payslips found for this pay period")
    headers = [
        "Mã NV",
        "Họ và tên",
        "Phòng ban",
        "Chức danh",
        "Cấp bậc",
        "Tình trạng NV",
        "Kỳ lương",
        "Ngày công chuẩn",
        "Ngày công thực tế",
        "Giờ OT",
        "Lương cơ bản (VNĐ)",
        "Phụ cấp (VNĐ)",
        "Thưởng (VNĐ)",
        "Lương OT (VNĐ)",
        "Tổng thu nhập / Gross (VNĐ)",
        "Bảo hiểm 10.5% (VNĐ)",
        "Thu nhập tính thuế (VNĐ)",
        "Thuế TNCN (VNĐ)",
        "Khấu trừ khác (VNĐ)",
        "Thực nhận / Net (VNĐ)",
        "Trạng thái phiếu",
    ]
    values = [
        [
            s.employee_id,
            s.employee_name_snapshot or e.full_name,
            s.department_snapshot or e.department,
            s.title_snapshot or e.title,
            s.level_snapshot or e.level,
            "Đang làm việc" if (s.employee_active_snapshot if s.employee_active_snapshot is not None else e.is_active) else "Đã nghỉ việc",
            p.name,
            s.standard_working_days or 0,
            s.actual_working_days or 0,
            s.overtime_hours or 0,
            s.base_salary,
            s.allowances,
            s.bonus,
            s.overtime_pay,
            s.gross_salary,
            s.insurance_deduction,
            s.taxable_income or 0,
            s.tax_deduction,
            s.other_deductions,
            s.net_salary,
            s.status,
        ]
        for s, e, p in rows
    ]
    file_bytes = build_xlsx(headers, values)
    return Response(
        content=file_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="payroll-{pay_period_id}.xlsx"'},
    )


async def _build_ml_training_rows_from_payroll(
    rows: list[tuple[PaySlip, Employee, PayPeriod]],
) -> list[dict[str, object]]:
    """Build 20-column Salary_Data.csv records from payroll Gross salary converted to training USD scale."""
    meta = await salary_prediction_service.get_metadata()
    title_to_family = meta.title_to_family if meta.model_loaded else {}
    title_to_seniority = meta.title_to_seniority if meta.model_loaded else {}
    rate = max(1.0, float(settings.ml_usd_to_vnd_rate) * max(0.01, float(settings.ml_market_factor)))
    is_yearly_train = settings.ml_train_salary_period.strip().lower() != "month"

    records: list[dict[str, object]] = []
    for slip, emp, period in rows:
        if slip.gross_salary <= 0:
            continue
        exp = float(emp.years_experience) if emp.years_experience is not None else 1.0
        age = float(emp.age) if emp.age is not None else max(22.0, exp + 22.0)
        if age < exp:
            age = exp + 18.0
        edu_label = (emp.education_level or "Bachelor's").strip() or "Bachelor's"
        edu_ord = EDUCATION_ORDINAL_MAP.get(edu_label.casefold(), 1)
        title = (slip.title_snapshot or emp.title).strip()
        job_family = title_to_family.get(title) or (emp.job_family or emp.department or "General").strip()
        seniority = title_to_seniority.get(title)
        if seniority is None:
            seniority = emp.seniority_level or LEVEL_TO_SENIORITY_MAP.get((emp.level or "").lower(), 2)
        years_at_company = compute_years_at_company(emp, reference_date=period.end_date)
        absence_days = float(slip.unpaid_leave_days) if slip.unpaid_leave_days > 0 else float(emp.sim_absence_days_per_month or 0.5)
        avg_hours = float(emp.sim_avg_hours_per_week or 40.0)
        if slip.overtime_hours and slip.overtime_hours > 0:
            avg_hours = round(min(168.0, avg_hours + slip.overtime_hours / 4.33), 2)

        salary_usd = round((slip.gross_salary * 12.0 / rate) if is_yearly_train else (slip.gross_salary / rate), 2)
        records.append(
            {
                "Age": round(age, 2),
                "Gender": (emp.gender or "Male").strip() or "Male",
                "Education Level": edu_label,
                "Job Title": title,
                "Years of Experience": round(exp, 2),
                "Education_Ordinal": edu_ord,
                "Career_Start_Age": round(max(0.0, age - exp), 4),
                "Seniority_Level": int(seniority),
                "Job_Family": job_family,
                "sim_avg_hours_per_week": avg_hours,
                "sim_projects_completed": float(emp.sim_projects_completed if emp.sim_projects_completed is not None else 3.0),
                "sim_years_at_company": years_at_company,
                "sim_num_job_changes": int(emp.sim_num_job_changes if emp.sim_num_job_changes is not None else 1),
                "sim_employment_type": (emp.sim_employment_type or "Full-time").strip() or "Full-time",
                "sim_work_mode": (emp.sim_work_mode or "Hybrid").strip() or "Hybrid",
                "sim_absence_days_per_month": round(min(31.0, max(0.0, absence_days)), 2),
                "sim_location_cost_level": int(emp.sim_location_cost_level if emp.sim_location_cost_level is not None else 2),
                "sim_company_size": (emp.sim_company_size or "51-500").strip() or "51-500",
                "sim_industry": (emp.sim_industry or "Technology").strip() or "Technology",
                "Salary": salary_usd,
            }
        )
    return records


@router.get("/export-ml-csv")
async def export_payroll_ml_csv(
    pay_period_id: str = Query(alias="payPeriodId"),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("hr")),
) -> Response:
    """Export approved payroll Gross income + 19 employee features as Salary_Data.csv-compatible rows."""
    rows = await list_pay_slips(db, pay_period_id)
    if not rows:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No payslips found for this pay period")
    records = await _build_ml_training_rows_from_payroll(rows)
    if not records:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Không có phiếu lương hợp lệ có Tổng thu nhập > 0")

    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=ML_TRAINING_CSV_COLUMNS)
    writer.writeheader()
    writer.writerows(records)
    csv_bytes = ("\ufeff" + buffer.getvalue()).encode("utf-8")
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="salary-data-ml-{pay_period_id}.csv"'},
    )


@router.post("/periods/{pay_period_id}/sync-ml", response_model=SyncPayrollToMLResult)
async def sync_payroll_to_ml(
    pay_period_id: str,
    retrain: bool = Query(default=True),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("hr")),
) -> SyncPayrollToMLResult:
    """Append approved payroll Gross income rows to Salary_Data.csv on ml_service and trigger retraining."""
    period = await db.get(PayPeriod, pay_period_id)
    if period is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Pay period not found")
    if period.status != "approved":
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Chỉ cho phép đẩy dữ liệu sang Salary_Data.csv từ kỳ lương đã được phê duyệt (approved).",
        )
    rows = await list_pay_slips(db, pay_period_id)
    approved_rows = [row for row in rows if row[0].status == "approved"]
    records = await _build_ml_training_rows_from_payroll(approved_rows)
    if not records:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Không có dòng dữ liệu lương hợp lệ để đồng bộ sang ML")

    ml_response = await salary_prediction_service.append_training_data(records, trigger_retrain=retrain)
    return SyncPayrollToMLResult(
        pay_period_id=pay_period_id,
        rows_submitted=len(records),
        rows_added=int(ml_response.get("rows_added", 0)),
        total_training_rows=ml_response.get("total_training_rows"),
        retrain_started=bool(ml_response.get("retrain_started", False)),
        message=str(ml_response.get("message", "Đã đồng bộ dữ liệu sang ML Service.")),
    )
