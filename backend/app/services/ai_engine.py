"""Async HTTP client delegating salary inference, SHAP, reports, and retrain to ml_service."""
from __future__ import annotations

from typing import Any

from fastapi import HTTPException
import httpx

from app.core.config import settings
from app.core.departments import FALLBACK_TITLES_BY_DEPARTMENT, group_titles_by_department
from app.schemas.ai import (
    AIMetadataOutput,
    AIModelReportOut,
    AIPredictInput,
    AIPredictOutput,
    RetrainStatusOut,
)


class SalaryPredictionService:
    """Thin HTTP adapter connecting the HR backend to the standalone ML microservice."""

    @property
    def _base_url(self) -> str:
        return settings.ml_service_url.rstrip("/")

    @staticmethod
    def _enrich_metadata(data: dict[str, Any]) -> AIMetadataOutput:
        meta = AIMetadataOutput(service_available=True, **data)
        titles = meta.job_titles or meta.categories.get("Job Title") or []
        meta.titles_by_department = group_titles_by_department(titles, meta.title_to_family)
        return meta

    async def get_metadata(self) -> AIMetadataOutput:
        try:
            async with httpx.AsyncClient(timeout=settings.ml_service_timeout) as client:
                response = await client.get(f"{self._base_url}/metadata")
                response.raise_for_status()
                data = response.json()
                return self._enrich_metadata(data)
        except httpx.HTTPError as exc:
            return AIMetadataOutput(
                service_available=False,
                model_loaded=False,
                titles_by_department={k: list(v) for k, v in FALLBACK_TITLES_BY_DEPARTMENT.items()},
                message=(
                    f"Không kết nối được tới ML Service ({self._base_url}). "
                    f"Hãy kiểm tra container ml_service đã chạy chưa ({exc.__class__.__name__})."
                ),
            )

    async def get_model_report(self) -> AIModelReportOut:
        try:
            async with httpx.AsyncClient(timeout=settings.ml_service_timeout) as client:
                response = await client.get(f"{self._base_url}/model-report")
                response.raise_for_status()
                data = response.json()
                return AIModelReportOut(service_available=True, **data)
        except httpx.HTTPError as exc:
            return AIModelReportOut(
                service_available=False,
                model_loaded=False,
                message=f"Không kết nối được tới ML Service ({self._base_url}): {exc.__class__.__name__}",
            )

    async def get_retrain_status(self) -> RetrainStatusOut:
        try:
            async with httpx.AsyncClient(timeout=settings.ml_service_timeout) as client:
                response = await client.get(f"{self._base_url}/retrain/status")
                response.raise_for_status()
                return RetrainStatusOut(service_available=True, **response.json())
        except httpx.HTTPError:
            return RetrainStatusOut(service_available=False, running=False)

    async def reload_model(self) -> AIMetadataOutput:
        try:
            async with httpx.AsyncClient(timeout=settings.ml_service_timeout) as client:
                response = await client.post(f"{self._base_url}/reload")
                response.raise_for_status()
                data = response.json()
                return self._enrich_metadata(data)
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=503,
                detail=f"Không thể nạp lại mô hình từ ML Service ({self._base_url}): {exc}",
            ) from exc

    async def predict(self, payload: AIPredictInput) -> AIPredictOutput:
        body = payload.model_dump(mode="json", by_alias=False, exclude={"employee_id"})
        try:
            async with httpx.AsyncClient(timeout=settings.ml_service_timeout) as client:
                response = await client.post(f"{self._base_url}/predict", json=body)
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=503,
                detail=(
                    f"Không kết nối được tới ML Service ({self._base_url}). "
                    "Kiểm tra xem container ml_service đã khởi động chưa."
                ),
            ) from exc

        if response.status_code in (422, 503):
            detail = self._extract_error_detail(response)
            raise HTTPException(status_code=response.status_code, detail=detail)

        if response.status_code >= 400:
            detail = self._extract_error_detail(response)
            raise HTTPException(status_code=502, detail=f"ML Service error: {detail}")

        return AIPredictOutput(**response.json())

    async def predict_batch(self, items: list[dict[str, Any]]) -> dict[str, Any]:
        try:
            async with httpx.AsyncClient(timeout=max(settings.ml_service_timeout, 60.0)) as client:
                response = await client.post(f"{self._base_url}/predict-batch", json={"items": items})
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=503,
                detail=f"Không kết nối được tới ML Service ({self._base_url}) để dự đoán hàng loạt.",
            ) from exc

        if response.status_code in (422, 503):
            raise HTTPException(status_code=response.status_code, detail=self._extract_error_detail(response))
        if response.status_code >= 400:
            raise HTTPException(status_code=502, detail=f"ML Service error: {self._extract_error_detail(response)}")
        return response.json()

    async def append_training_data(self, rows: list[dict[str, Any]], *, trigger_retrain: bool = True) -> dict[str, Any]:
        try:
            async with httpx.AsyncClient(timeout=settings.ml_retrain_timeout) as client:
                response = await client.post(
                    f"{self._base_url}/training-data/append-and-retrain",
                    json={"rows": rows, "trigger_retrain": trigger_retrain},
                )
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=503,
                detail=f"Không kết nối được tới ML Service ({self._base_url}) để nạp dữ liệu huấn luyện.",
            ) from exc

        if response.status_code in (422, 503):
            raise HTTPException(status_code=response.status_code, detail=self._extract_error_detail(response))
        if response.status_code >= 400:
            raise HTTPException(status_code=502, detail=f"ML Service error: {self._extract_error_detail(response)}")
        return response.json()

    @staticmethod
    def _extract_error_detail(response: httpx.Response) -> str:
        try:
            data = response.json()
            if isinstance(data, dict) and "detail" in data:
                return str(data["detail"])
        except ValueError:
            pass
        return response.text or f"HTTP {response.status_code}"


salary_prediction_service = SalaryPredictionService()
