import csv
import io
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_roles
from app.core.config import settings
from app.core.database import get_db
from app.core.departments import is_employee_in_manager_team, manager_team_filter
from app.models.ai_prediction import AIPrediction
from app.models.employee import Employee
from app.models.leave import LeaveRequest
from app.models.overtime import OvertimeRequest
from app.models.payroll_proposal import PayrollProposal
from app.models.performance_assessment import EmployeePerformanceAssessment
from app.models.user import User
from app.schemas.ai import (
    AIMetadataOutput,
    AIModelReportOut,
    AIPredictInput,
    AIPredictOutput,
    CompanyPredictResultOut,
    EmployeeSinglePredictOut,
    EmployeeVarianceOut,
    FeatureContribution,
    HRInsightsOut,
    RetrainStatusOut,
    TeamInsightsOut,
    TeamMemberInsightOut,
    TeamPredictResultOut,
)
from app.services.ai_engine import salary_prediction_service
from app.services.employee_level import employee_to_ml_predict_body

router = APIRouter(prefix="/ai-salary", tags=["ai-salary"])

ML_FEATURE_COLUMNS = [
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
]


def _classify_variance(change_percent: float) -> str:
    if change_percent >= 10.0:
        return "Underpaid"
    if change_percent <= -10.0:
        return "Overpaid"
    return "Trong dải"


async def _build_hr_insights(db: AsyncSession) -> HRInsightsOut:
    active_employees = list(
        await db.scalars(select(Employee).where(Employee.is_active.is_(True)).order_by(Employee.full_name))
    )
    emp_map = {emp.id: emp for emp in active_employees}
    current_payroll = sum(int(emp.base_salary or 0) for emp in active_employees)

    if not active_employees:
        return HRInsightsOut(
            total_active_employees=0,
            predicted_employees=0,
            current_monthly_payroll=0,
            projected_monthly_payroll=0,
            payroll_delta=0,
            underpaid_count=0,
            in_range_count=0,
            overpaid_count=0,
            top_changes=[],
            last_run_at=None,
        )

    all_preds = list(
        await db.scalars(
            select(AIPrediction)
            .where(AIPrediction.employee_id.in_(list(emp_map.keys())))
            .order_by(desc(AIPrediction.created_at))
        )
    )
    latest_by_emp: dict[str, AIPrediction] = {}
    for pred in all_preds:
        if pred.employee_id and pred.employee_id not in latest_by_emp:
            latest_by_emp[pred.employee_id] = pred

    variances: list[EmployeeVarianceOut] = []
    underpaid = 0
    in_range = 0
    overpaid = 0
    projected_payroll = 0
    last_run = None

    for emp in active_employees:
        pred = latest_by_emp.get(emp.id)
        if pred is None:
            projected_payroll += int(emp.base_salary or 0)
            continue

        if last_run is None or pred.created_at > last_run:
            last_run = pred.created_at

        current = int(emp.base_salary or 0)
        predicted = int(pred.predicted_median)
        projected_payroll += predicted
        delta_amount = predicted - current
        delta_pct = round(((predicted / current) - 1.0) * 100.0, 2) if current > 0 else float(pred.change_percent)
        flag = _classify_variance(delta_pct)
        if flag == "Underpaid":
            underpaid += 1
        elif flag == "Overpaid":
            overpaid += 1
        else:
            in_range += 1

        top_factors: list[FeatureContribution] = []
        for raw_item in (pred.explanation_json or [])[:3]:
            try:
                top_factors.append(FeatureContribution(**raw_item))
            except Exception:
                continue

        variances.append(
            EmployeeVarianceOut(
                prediction_id=pred.id,
                employee_id=emp.id,
                employee_name=emp.full_name,
                department=emp.department,
                title=emp.title,
                level=emp.level,
                current_salary=current,
                predicted_min=int(pred.predicted_min),
                predicted_median=predicted,
                predicted_max=int(pred.predicted_max),
                change_amount=delta_amount,
                change_percent=delta_pct,
                flag=flag,
                top_factors=top_factors,
                model_version=pred.model_version,
                predicted_at=pred.created_at,
            )
        )

    variances.sort(key=lambda item: abs(item.change_percent), reverse=True)
    return HRInsightsOut(
        total_active_employees=len(active_employees),
        predicted_employees=len(latest_by_emp),
        current_monthly_payroll=current_payroll,
        projected_monthly_payroll=projected_payroll,
        payroll_delta=projected_payroll - current_payroll,
        underpaid_count=underpaid,
        in_range_count=in_range,
        overpaid_count=overpaid,
        top_changes=variances,
        last_run_at=last_run,
    )


@router.get("/metadata", response_model=AIMetadataOutput)
async def get_ai_metadata(_: User = Depends(get_current_user)) -> AIMetadataOutput:
    return await salary_prediction_service.get_metadata()


@router.get("/model-report", response_model=AIModelReportOut)
async def get_ai_model_report(_: User = Depends(require_roles("hr"))) -> AIModelReportOut:
    return await salary_prediction_service.get_model_report()


@router.get("/retrain-status", response_model=RetrainStatusOut)
async def get_ai_retrain_status(_: User = Depends(require_roles("hr"))) -> RetrainStatusOut:
    return await salary_prediction_service.get_retrain_status()


@router.get("/model-report/export")
async def export_ai_model_report(_: User = Depends(require_roles("hr"))) -> Response:
    report = await salary_prediction_service.get_model_report()
    if not report.model_loaded:
        raise HTTPException(status_code=503, detail=report.message or "Mô hình ML chưa được nạp")

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["Model Type", report.model_type or ""])
    writer.writerow(["Training Rows", report.training_rows or 0])
    writer.writerow(["MAE (USD)", report.metrics.get("MAE", "")])
    writer.writerow(["RMSE (USD)", report.metrics.get("RMSE", "")])
    writer.writerow(["R2", report.metrics.get("R2", "")])
    writer.writerow(["Exchange Rate (VND/USD)", report.usd_to_vnd_rate])
    writer.writerow(["Vietnam Market Factor", report.market_factor])
    writer.writerow(["Importance Method", report.importance_method])
    writer.writerow([])
    writer.writerow(["Rank", "Feature Field", "Feature Label", "Importance Score", "Weight (%)"])
    for item in report.feature_importances:
        writer.writerow([item.rank, item.field, item.feature, item.importance, item.weight_percent])

    csv_bytes = ("\ufeff" + buffer.getvalue()).encode("utf-8")
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="ai-model-weights-report.csv"'},
    )


@router.post("/reload", response_model=AIMetadataOutput)
async def reload_ai_model(_: User = Depends(require_roles("hr"))) -> AIMetadataOutput:
    return await salary_prediction_service.reload_model()


@router.post("/predict", response_model=AIPredictOutput)
async def predict_salary(
    payload: AIPredictInput,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AIPredictOutput:
    return await _predict_and_record(payload, user, db)


@router.post("/simulate", response_model=AIPredictOutput)
async def simulate_salary(
    payload: AIPredictInput,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AIPredictOutput:
    return await _predict_and_record(payload, user, db)


async def _predict_and_record(payload: AIPredictInput, user: User, db: AsyncSession) -> AIPredictOutput:
    target_employee_id = payload.employee_id if (user.role == "hr" and payload.employee_id) else user.employee_id
    result = await salary_prediction_service.predict(payload)
    db.add(
        AIPrediction(
            id=f"AIP-{uuid4().hex[:20].upper()}",
            employee_id=target_employee_id,
            created_by=user.id,
            input_features=result.resolved_features or payload.model_dump(mode="json", exclude={"employee_id"}),
            predicted_min=result.min_salary,
            predicted_median=result.median_salary,
            predicted_max=result.max_salary,
            change_percent=result.change_percent,
            model_version=result.model_version,
            explanation_method=result.explanation_method,
            explanation_json=[item.model_dump(mode="json") for item in result.contributions],
        )
    )
    await db.commit()
    return result


@router.get("/hr-insights", response_model=HRInsightsOut)
async def get_hr_insights(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("hr")),
) -> HRInsightsOut:
    return await _build_hr_insights(db)


async def _build_team_insights(db: AsyncSession, manager: Employee) -> TeamInsightsOut:
    team_members = list(
        await db.scalars(
            select(Employee)
            .where(manager_team_filter(manager), Employee.is_active.is_(True))
            .order_by(Employee.full_name)
        )
    )
    member_ids = [m.id for m in team_members]

    if not member_ids:
        return TeamInsightsOut(
            manager_id=manager.id,
            manager_name=manager.full_name,
            department=manager.department,
            team_size=0,
            average_kpi=0.0,
            pending_proposals_count=0,
            pending_leave_count=0,
            pending_overtime_count=0,
            underpaid_count=0,
            in_range_count=0,
            overpaid_count=0,
            members=[],
        )

    preds = list(
        await db.scalars(
            select(AIPrediction)
            .where(AIPrediction.employee_id.in_(member_ids))
            .order_by(desc(AIPrediction.created_at))
        )
    )
    latest_pred_by_emp: dict[str, AIPrediction] = {}
    for pred in preds:
        if pred.employee_id and pred.employee_id not in latest_pred_by_emp:
            latest_pred_by_emp[pred.employee_id] = pred

    assessments = list(
        await db.scalars(
            select(EmployeePerformanceAssessment)
            .where(EmployeePerformanceAssessment.employee_id.in_(member_ids))
            .order_by(EmployeePerformanceAssessment.assessed_on.asc())
        )
    )
    kpi_hist_by_emp: dict[str, list[float]] = {}
    for a in assessments:
        if a.kpi_score is not None:
            kpi_hist_by_emp.setdefault(a.employee_id, []).append(round(float(a.kpi_score), 1))

    pending_proposals = list(
        await db.scalars(
            select(PayrollProposal).where(
                PayrollProposal.employee_id.in_(member_ids),
                PayrollProposal.status == "pending",
            )
        )
    )
    pending_prop_emp_ids = {p.employee_id for p in pending_proposals}

    pending_leaves = list(
        await db.scalars(
            select(LeaveRequest.id).where(
                LeaveRequest.employee_id.in_(member_ids),
                LeaveRequest.status == "pending",
            )
        )
    )
    pending_ot = list(
        await db.scalars(
            select(OvertimeRequest.id).where(
                OvertimeRequest.employee_id.in_(member_ids),
                OvertimeRequest.status == "pending",
            )
        )
    )

    items: list[TeamMemberInsightOut] = []
    underpaid = 0
    in_range = 0
    overpaid = 0

    for emp in team_members:
        pred = latest_pred_by_emp.get(emp.id)
        current = int(emp.base_salary or 0)
        pred_min = int(pred.predicted_min) if pred else None
        pred_med = int(pred.predicted_median) if pred else None
        pred_max = int(pred.predicted_max) if pred else None
        delta_amt = (pred_med - current) if pred_med is not None else None
        delta_pct = round(((pred_med / current) - 1.0) * 100.0, 2) if (pred_med is not None and current > 0) else None

        if delta_pct is not None:
            flag = _classify_variance(delta_pct)
            if flag == "Underpaid":
                underpaid += 1
            elif flag == "Overpaid":
                overpaid += 1
            else:
                in_range += 1
        else:
            flag = "Chưa có AI"

        top_factors: list[FeatureContribution] = []
        if pred and pred.explanation_json:
            for raw_item in pred.explanation_json[:5]:
                try:
                    top_factors.append(FeatureContribution(**raw_item))
                except Exception:
                    continue

        hist = kpi_hist_by_emp.get(emp.id, [])
        if not hist:
            hist = [round(float(emp.kpi_score), 1)]

        items.append(
            TeamMemberInsightOut(
                employee_id=emp.id,
                employee_name=emp.full_name,
                department=emp.department,
                title=emp.title,
                level=emp.level,
                kpi_score=round(float(emp.kpi_score), 1),
                soft_skill_score=round(float(emp.soft_skill_score), 1) if emp.soft_skill_score is not None else None,
                years_experience=emp.years_experience,
                kpi_history=hist[-6:],
                current_salary=current,
                predicted_min=pred_min,
                predicted_median=pred_med,
                predicted_max=pred_max,
                change_amount=delta_amt,
                change_percent=delta_pct,
                flag=flag,
                has_pending_proposal=emp.id in pending_prop_emp_ids,
                top_factors=top_factors,
            )
        )

    avg_kpi = round(sum(float(m.kpi_score) for m in team_members) / len(team_members), 1)
    return TeamInsightsOut(
        manager_id=manager.id,
        manager_name=manager.full_name,
        department=manager.department,
        team_size=len(team_members),
        average_kpi=avg_kpi,
        pending_proposals_count=len(pending_proposals),
        pending_leave_count=len(pending_leaves),
        pending_overtime_count=len(pending_ot),
        underpaid_count=underpaid,
        in_range_count=in_range,
        overpaid_count=overpaid,
        members=items,
    )


@router.get("/team-insights", response_model=TeamInsightsOut)
async def get_team_insights(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("manager")),
) -> TeamInsightsOut:
    if not user.employee_id:
        raise HTTPException(status_code=404, detail="Tài khoản Manager chưa được liên kết với hồ sơ nhân sự.")
    manager = await db.get(Employee, user.employee_id)
    if manager is None:
        raise HTTPException(status_code=404, detail="Không tìm thấy hồ sơ Manager.")
    return await _build_team_insights(db, manager)


@router.post("/predict-team", response_model=TeamPredictResultOut)
async def predict_team_salaries(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("manager")),
) -> TeamPredictResultOut:
    if not user.employee_id:
        raise HTTPException(status_code=404, detail="Tài khoản Manager chưa được liên kết với hồ sơ nhân sự.")
    manager = await db.get(Employee, user.employee_id)
    if manager is None:
        raise HTTPException(status_code=404, detail="Không tìm thấy hồ sơ Manager.")

    team_members = list(
        await db.scalars(
            select(Employee)
            .where(manager_team_filter(manager), Employee.is_active.is_(True))
            .order_by(Employee.full_name)
        )
    )
    if not team_members:
        raise HTTPException(status_code=404, detail="Không có nhân viên đang làm việc trong phòng ban để dự đoán.")

    items = [
        {"employee_id": emp.id, "payload": employee_to_ml_predict_body(emp)}
        for emp in team_members
    ]
    batch_response = await salary_prediction_service.predict_batch(items)
    raw_results = batch_response.get("results", [])
    raw_errors = batch_response.get("errors", [])

    for entry in raw_results:
        emp_id = entry["employee_id"]
        pred = AIPredictOutput(**entry["prediction"])
        db.add(
            AIPrediction(
                id=f"AIP-{uuid4().hex[:20].upper()}",
                employee_id=emp_id,
                created_by=user.id,
                input_features=pred.resolved_features,
                predicted_min=pred.min_salary,
                predicted_median=pred.median_salary,
                predicted_max=pred.max_salary,
                change_percent=pred.change_percent,
                model_version=pred.model_version,
                explanation_method=pred.explanation_method,
                explanation_json=[item.model_dump(mode="json") for item in pred.contributions],
            )
        )
    await db.commit()
    insights = await _build_team_insights(db, manager)
    return TeamPredictResultOut(
        total_team_members=len(team_members),
        predicted_count=len(raw_results),
        failed_count=len(raw_errors),
        errors=[{"employeeId": str(e.get("employee_id", "")), "detail": str(e.get("detail", ""))} for e in raw_errors],
        insights=insights,
    )


@router.post("/predict-employee/{employee_id}", response_model=EmployeeSinglePredictOut)
async def predict_single_employee_salary(
    employee_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("manager", "hr")),
) -> EmployeeSinglePredictOut:
    employee = await db.get(Employee, employee_id)
    if employee is None or not employee.is_active:
        raise HTTPException(status_code=404, detail="Không tìm thấy nhân viên đang làm việc.")

    if user.role == "manager":
        manager = await db.get(Employee, user.employee_id) if user.employee_id else None
        if manager is None or not is_employee_in_manager_team(employee, manager):
            raise HTTPException(
                status_code=403,
                detail="Bạn chỉ có thể chạy dự đoán AI cho nhân viên thuộc phòng ban mình quản lý.",
            )

    body = employee_to_ml_predict_body(employee)
    payload = AIPredictInput(**body)
    pred = await salary_prediction_service.predict(payload)
    db.add(
        AIPrediction(
            id=f"AIP-{uuid4().hex[:20].upper()}",
            employee_id=employee.id,
            created_by=user.id,
            input_features=pred.resolved_features,
            predicted_min=pred.min_salary,
            predicted_median=pred.median_salary,
            predicted_max=pred.max_salary,
            change_percent=pred.change_percent,
            model_version=pred.model_version,
            explanation_method=pred.explanation_method,
            explanation_json=[item.model_dump(mode="json") for item in pred.contributions],
        )
    )
    await db.commit()

    current_salary = int(employee.base_salary or 0)
    delta_pct = round(((pred.median_salary / current_salary) - 1.0) * 100.0, 2) if current_salary > 0 else float(pred.change_percent)
    return EmployeeSinglePredictOut(
        employee_id=employee.id,
        employee_name=employee.full_name,
        department=employee.department,
        title=employee.title,
        current_salary=current_salary,
        flag=_classify_variance(delta_pct),
        prediction=pred,
    )


@router.post("/predict-company", response_model=CompanyPredictResultOut)
async def predict_company_salaries(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_roles("hr")),
) -> CompanyPredictResultOut:
    employees = list(
        await db.scalars(select(Employee).where(Employee.is_active.is_(True)).order_by(Employee.full_name))
    )
    if not employees:
        raise HTTPException(status_code=404, detail="Không có nhân viên đang làm việc để chạy dự đoán")

    items = [
        {"employee_id": emp.id, "payload": employee_to_ml_predict_body(emp)}
        for emp in employees
    ]
    batch_response = await salary_prediction_service.predict_batch(items)
    raw_results = batch_response.get("results", [])
    raw_errors = batch_response.get("errors", [])

    for entry in raw_results:
        emp_id = entry["employee_id"]
        pred = AIPredictOutput(**entry["prediction"])
        db.add(
            AIPrediction(
                id=f"AIP-{uuid4().hex[:20].upper()}",
                employee_id=emp_id,
                created_by=user.id,
                input_features=pred.resolved_features,
                predicted_min=pred.min_salary,
                predicted_median=pred.median_salary,
                predicted_max=pred.max_salary,
                change_percent=pred.change_percent,
                model_version=pred.model_version,
                explanation_method=pred.explanation_method,
                explanation_json=[item.model_dump(mode="json") for item in pred.contributions],
            )
        )
    await db.commit()
    insights = await _build_hr_insights(db)
    return CompanyPredictResultOut(
        predicted_count=len(raw_results),
        failed_count=len(raw_errors),
        errors=[{"employeeId": str(e.get("employee_id", "")), "detail": str(e.get("detail", ""))} for e in raw_errors],
        insights=insights,
    )


@router.get("/predictions/export")
async def export_employee_predictions_csv(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("hr")),
) -> Response:
    """Export detailed per-employee salary predictions sorted by largest variance."""
    insights = await _build_hr_insights(db)
    if not insights.top_changes:
        raise HTTPException(status_code=404, detail="Chưa có kết quả dự đoán cho nhân viên nào. Hãy bấm chạy dự đoán toàn công ty trước.")

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow([
        "Mã NV",
        "Họ và tên",
        "Phòng ban",
        "Chức danh",
        "Cấp bậc",
        "Lương hiện tại (VNĐ/tháng)",
        "AI tối thiểu (VNĐ/tháng)",
        "AI trung vị (VNĐ/tháng)",
        "AI tối đa (VNĐ/tháng)",
        "Chênh lệch (VNĐ)",
        "Chênh lệch (%)",
        "Phân loại",
        "Top yếu tố ảnh hưởng (SHAP)",
        "Phiên bản mô hình",
        "Thời điểm dự đoán",
    ])
    for item in insights.top_changes:
        factors = " | ".join(
            f"{f.feature}: {'+' if f.percent_impact >= 0 else ''}{f.percent_impact:.1f}%"
            for f in item.top_factors
        )
        writer.writerow([
            item.employee_id,
            item.employee_name,
            item.department,
            item.title,
            item.level,
            item.current_salary,
            item.predicted_min,
            item.predicted_median,
            item.predicted_max,
            item.change_amount,
            item.change_percent,
            item.flag,
            factors,
            item.model_version,
            item.predicted_at.isoformat(),
        ])

    csv_bytes = ("\ufeff" + buffer.getvalue()).encode("utf-8")
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="employee-ai-predictions.csv"'},
    )


@router.get("/predictions/export-ml-csv")
async def export_predictions_ml_csv(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("hr")),
) -> Response:
    """Export recent AI predictions in 19-feature ML CSV format for audit/review."""
    preds = list(
        await db.scalars(select(AIPrediction).order_by(desc(AIPrediction.created_at)).limit(500))
    )
    if not preds:
        raise HTTPException(status_code=404, detail="Chưa có bản ghi dự đoán nào để xuất CSV ML.")

    rate = max(1.0, float(settings.ml_usd_to_vnd_rate) * max(0.01, float(settings.ml_market_factor)))
    is_yearly = settings.ml_train_salary_period.strip().lower() != "month"
    fieldnames = [*ML_FEATURE_COLUMNS, "Predicted_Salary_USD", "Predicted_Salary_VND", "Employee_ID", "Predicted_At"]
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=fieldnames)
    writer.writeheader()
    for pred in preds:
        features = pred.input_features or {}
        row = {col: features.get(col, "") for col in ML_FEATURE_COLUMNS}
        pred_usd = round((pred.predicted_median * 12.0 / rate) if is_yearly else (pred.predicted_median / rate), 2)
        row["Predicted_Salary_USD"] = pred_usd
        row["Predicted_Salary_VND"] = pred.predicted_median
        row["Employee_ID"] = pred.employee_id or ""
        row["Predicted_At"] = pred.created_at.isoformat()
        writer.writerow(row)

    csv_bytes = ("\ufeff" + buffer.getvalue()).encode("utf-8")
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="ai-predictions-ml-log.csv"'},
    )
