from datetime import date, datetime

from pydantic import Field, model_validator

from app.schemas.common import APIModel


class TaxDeductionOut(APIModel):
    name: str
    amount: int


class PayPeriodOut(APIModel):
    id: str
    name: str
    start_date: date
    end_date: date
    status: str


class PayPeriodCreate(APIModel):
    id: str | None = Field(default=None, max_length=40)
    name: str = Field(min_length=2, max_length=120)
    start_date: date
    end_date: date

    @model_validator(mode="after")
    def validate_dates(self) -> "PayPeriodCreate":
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date")
        return self


class PaySlipOut(APIModel):
    id: str
    employee_id: str
    employee_name: str
    department: str | None = None
    title: str | None = None
    level: str | None = None
    employee_active: bool = True
    pay_period_id: str
    pay_period_name: str | None = None
    base_salary: int
    allowances: int
    bonus: int
    overtime_pay: int
    gross_salary: int
    tax_deduction: int
    insurance_deduction: int
    other_deductions: int
    taxable_income: int = 0
    tax_breakdown: list[TaxDeductionOut] = Field(default_factory=list)
    insurance_breakdown: list[TaxDeductionOut] = Field(default_factory=list)
    standard_working_days: float | None = None
    actual_working_days: float | None = None
    unpaid_leave_days: float = 0.0
    overtime_hours: float = 0.0
    net_salary: int
    status: str
    issue_date: date | None = None


class PaySlipUpdate(APIModel):
    allowances: int | None = Field(default=None, ge=0, le=500_000_000)
    bonus: int | None = Field(default=None, ge=0, le=1_000_000_000)
    other_deductions: int | None = Field(default=None, ge=0, le=500_000_000)


class MyCompensationOut(APIModel):
    employee_id: str
    employee_name: str
    department: str
    title: str
    base_salary: int
    latest_payslip: PaySlipOut | None = None


class CalculatePayrollRequest(APIModel):
    pay_period_id: str


class CalculatePayrollResponse(APIModel):
    items: list[PaySlipOut]
    total: int


class PayrollProposalOut(APIModel):
    id: str
    employee_id: str
    employee_name: str
    department: str
    pay_period_id: str
    proposed_change_percent: float
    proposed_change_amount: int
    current_salary: int | None = None
    proposed_salary: int | None = None
    prediction_id: str | None = None
    reason: str
    status: str
    decided_at: datetime | None = None
    decision_note: str | None = None


class PayrollProposalCreate(APIModel):
    employee_id: str = Field(min_length=2, max_length=40)
    proposed_change_percent: float = Field(ge=-50.0, le=100.0)
    reason: str = Field(min_length=4, max_length=2000)
    pay_period_id: str | None = Field(default=None, max_length=40)


class PayrollProposalDecision(APIModel):
    decision: str = Field(pattern="^(approved|rejected)$")
    decision_note: str | None = Field(default=None, max_length=2000)


class SyncPayrollToMLResult(APIModel):
    pay_period_id: str
    rows_submitted: int
    rows_added: int
    total_training_rows: int | None = None
    retrain_started: bool = False
    message: str
