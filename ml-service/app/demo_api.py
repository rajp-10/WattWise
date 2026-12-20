from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock
import uuid
import os
import tempfile

from fastapi import FastAPI, File, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from app.vision.video_processor import VideoProcessor


UPLOAD_DIR = Path(
    os.getenv(
        "WATTWISE_UPLOAD_DIR",
        str(Path(tempfile.gettempdir()) / "wattwise_uploads")
    )
)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

MAX_FILE_SIZE = 100 * 1024 * 1024

processing_lock = Lock()


@asynccontextmanager
async def lifespan(app: FastAPI):

    print("Loading WattWise vision model...")

    app.state.processor = VideoProcessor()

    print("Vision model ready.")

    yield


app = FastAPI(
    title="WattWise Standalone Demo API",
    version="1.0.0",
    lifespan=lifespan
)


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"]
)


@app.get("/health")
def health():

    return {
        "status": "ready",
        "service": "WattWise Vision Demo",
        "mode": "standalone_demo"
    }


@app.post("/demo/process-video")
def process_video(file: UploadFile = File(...)):

    filename = Path(file.filename or "video").name
    extension = Path(filename).suffix.lower()

    if extension not in {".mp4", ".webm"}:
        raise HTTPException(
            status_code=400,
            detail="Only MP4 and WebM videos are supported."
        )

    if not processing_lock.acquire(blocking=False):
        raise HTTPException(
            status_code=409,
            detail="Another video is being processed."
        )

    temp_path = UPLOAD_DIR / f"{uuid.uuid4().hex}{extension}"

    try:

        total_size = 0

        with temp_path.open("wb") as output:

            while True:

                chunk = file.file.read(1024 * 1024)

                if not chunk:
                    break

                total_size += len(chunk)

                if total_size > MAX_FILE_SIZE:
                    raise HTTPException(
                        status_code=413,
                        detail="Maximum file size is 100 MB."
                    )

                output.write(chunk)

        result = app.state.processor.process(
            temp_path,
            file_name=filename
        )

        return result

    except ValueError as exc:

        raise HTTPException(
            status_code=400,
            detail=str(exc)
        )

    finally:

        try:
            file.file.close()
            temp_path.unlink(missing_ok=True)
        finally:
            processing_lock.release()
