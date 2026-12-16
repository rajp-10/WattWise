"""FastAPI dependencies for accessing the loaded ExpectedEnergyModel bundle."""

from __future__ import annotations

from fastapi import HTTPException, Request, status

from app.models.predictor import ExpectedEnergyModel


def get_loaded_model(request: Request) -> ExpectedEnergyModel:
    """Return the loaded ExpectedEnergyModel from app.state or raise HTTP 503."""
    model: ExpectedEnergyModel | None = getattr(request.app.state, "model", None)
    if model is None:
        load_err = getattr(request.app.state, "model_load_error", "Model bundle not loaded.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Expected-energy model is unavailable: {load_err}",
        )
    return model