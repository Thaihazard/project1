"""Async HTTP client delegating salary inference and SHAP analysis to ml_service."""
from __future__ import annotations

from fastapi import HTTPException
import httpx

from app.core.config import settings
from app.schemas.ai import AIMetadataOutput, AIPredictInput, AIPredictOutput


class SalaryPredictionService:
    """Thin HTTP adapter connecting the HR backend to the standalone ML microservice."""

    @property
    def _base_url(self) -> str:
        return settings.ml_service_url.rstrip("/")

    async def get_metadata(self) -> AIMetadataOutput:
        try:
            async with httpx.AsyncClient(timeout=settings.ml_service_timeout) as client:
                response = await client.get(f"{self._base_url}/metadata")
                response.raise_for_status()
                data = response.json()
                return AIMetadataOutput(service_available=True, **data)
        except httpx.HTTPError as exc:
            return AIMetadataOutput(
                service_available=False,
                model_loaded=False,
                message=(
                    f"Không kết nối được tới ML Service ({self._base_url}). "
                    f"Hãy kiểm tra container ml_service đã chạy chưa ({exc.__class__.__name__})."
                ),
            )

    async def reload_model(self) -> AIMetadataOutput:
        try:
            async with httpx.AsyncClient(timeout=settings.ml_service_timeout) as client:
                response = await client.post(f"{self._base_url}/reload")
                response.raise_for_status()
                data = response.json()
                return AIMetadataOutput(service_available=True, **data)
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=503,
                detail=f"Không thể nạp lại mô hình từ ML Service ({self._base_url}): {exc}",
            ) from exc

    async def predict(self, payload: AIPredictInput) -> AIPredictOutput:
        body = payload.model_dump(mode="json", by_alias=False)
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
