"""FastAPI application entrypoint for the WattWise ML service (Phase 9)."""

from __future__ import annotations

from contextlib import asynccontextmanager
import logging
from pathlib import Path
import uuid

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.api.routes import router
from app.api.schemas import ErrorResponse
from app.core.settings import get_model_dir
from app.models.predictor import ExpectedEnergyModel

logger = logging.getLogger("wattwise.ml_service")


def create_app(
    *,
    model: ExpectedEnergyModel | None = None,
    model_dir: str | Path | None = None,
    load_on_startup: bool = True,
) -> FastAPI:
    """Create and configure the WattWise ML FastAPI application."""

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if model is not None:
            app.state.model = model
            app.state.model_load_error = None
        elif load_on_startup:
            target_dir = Path(model_dir) if model_dir is not None else get_model_dir()
            try:
                app.state.model = ExpectedEnergyModel.load(target_dir)
                app.state.model_load_error = None
                logger.info(
                    "Loaded model %s from %s",
                    app.state.model.model_version,
                    target_dir,
                )
            except Exception as exc:
                app.state.model = None
                app.state.model_load_error = str(exc)
                logger.warning("Failed to load model from %s: %s", target_dir, exc)
        else:
            app.state.model = None
            app.state.model_load_error = "Startup model loading disabled."
        yield

    app = FastAPI(
        title="WattWise ML Service",
        version="1.0.0",
        description="Expected-energy prediction, validation, and anomaly detection service.",
        lifespan=lifespan,
    )

    @app.middleware("http")
    async def request_id_middleware(request: Request, call_next):
        req_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        request.state.request_id = req_id
        response = await call_next(request)
        response.headers["X-Request-ID"] = req_id
        return response

    @app.exception_handler(HTTPException)
    async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
        req_id = getattr(request.state, "request_id", str(uuid.uuid4()))
        payload = ErrorResponse(
            request_id=req_id,
            error="http_error",
            detail=exc.detail,
        )
        return JSONResponse(
            status_code=exc.status_code,
            content=payload.model_dump(),
            headers={"X-Request-ID": req_id},
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        req_id = getattr(request.state, "request_id", str(uuid.uuid4()))
        payload = ErrorResponse(
            request_id=req_id,
            error="validation_error",
            detail=exc.errors(),
        )
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content=payload.model_dump(),
            headers={"X-Request-ID": req_id},
        )

    @app.exception_handler(ValueError)
    async def value_error_handler(request: Request, exc: ValueError) -> JSONResponse:
        req_id = getattr(request.state, "request_id", str(uuid.uuid4()))
        payload = ErrorResponse(
            request_id=req_id,
            error="bad_request",
            detail=str(exc),
        )
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content=payload.model_dump(),
            headers={"X-Request-ID": req_id},
        )

    app.include_router(router)
    return app


app = create_app()