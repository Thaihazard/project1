from datetime import date, datetime, timedelta, timezone

from pydantic import field_serializer

from app.schemas.common import APIModel

VN_OFFSET = timezone(timedelta(hours=7))


def to_vn_datetime(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc).astimezone(VN_OFFSET)
    return value.astimezone(VN_OFFSET)


class ServerTimeOut(APIModel):
    server_date: date
    server_time: str
    timezone: str = "Asia/Ho_Chi_Minh"


class AttendanceOut(APIModel):
    id: str
    employee_id: str
    employee_name: str | None = None
    department: str | None = None
    attendance_date: date
    attendance_date_display: str | None = None
    check_in: datetime
    check_in_display: str | None = None
    check_out: datetime | None = None
    check_out_display: str | None = None
    worked_hours: float | None = None
    timezone: str = "Asia/Ho_Chi_Minh"
    status: str

    @field_serializer("check_in", "check_out", when_used="unless-none")
    def serialize_timestamp_as_vn(self, value: datetime) -> datetime:
        return to_vn_datetime(value)
