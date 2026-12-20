import math
from pathlib import Path

import cv2
import os 
from app.vision.occupancy import OccupancyDetector
from app.vision.lighting import detect_lighting
from app.vision.alerts import generate_alert


MODEL_PATH = os.getenv(
    "WATTWISE_YOLO_MODEL",
    "yolo11n.pt"
)

VACANCY_THRESHOLD = 5
MAX_DURATION_SECONDS = 60


class VideoProcessor:

    def __init__(self):
        self.detector = OccupancyDetector(MODEL_PATH)

    def process(self, video_path, file_name=None):

        video_path = Path(video_path)
        file_name = file_name or video_path.name

        cap = cv2.VideoCapture(str(video_path))

        try:
            if not cap.isOpened():
                raise ValueError("Cannot open video.")

            fps = cap.get(cv2.CAP_PROP_FPS)
            frame_count = cap.get(cv2.CAP_PROP_FRAME_COUNT)

            if (
                not math.isfinite(fps)
                or not math.isfinite(frame_count)
                or fps <= 0
                or frame_count <= 0
            ):
                raise ValueError("Invalid video metadata.")

            duration = frame_count / fps

            if duration > MAX_DURATION_SECONDS:
                raise ValueError(
                    "Demo supports videos up to 60 seconds."
                )

            observations = []
            vacant_since = None

            for second in range(math.ceil(duration)):

                cap.set(
                    cv2.CAP_PROP_POS_MSEC,
                    second * 1000
                )

                success, frame = cap.read()

                if not success:
                    vacant_since = None

                    observation = {
                        "timestamp_seconds": second,
                        "person_count": None,
                        "occupancy_status": "UNKNOWN",
                        "vacancy_duration_seconds": None,
                        "vacancy_confirmed": False
                    }

                else:
                    result = self.detector.detect(frame)
                    count = result["person_count"]

                    if count == 0:
                        if vacant_since is None:
                            vacant_since = second

                        vacancy_duration = second - vacant_since

                    else:
                        vacant_since = None
                        vacancy_duration = 0

                    observation = {
                        "timestamp_seconds": second,
                        "person_count": count,
                        "occupancy_status":
                            result["occupancy_status"],
                        "vacancy_duration_seconds":
                            vacancy_duration,
                        "vacancy_confirmed": (
                            count == 0
                            and vacancy_duration
                            >= VACANCY_THRESHOLD
                        )
                    }

                lighting = detect_lighting(
                    frame if success else None,
                    Path(file_name).stem
                )

                observation.update(lighting)

                observation["fan_state"] = "UNKNOWN"
                observation["lights_on"] = None
                observation["fans_running"] = None

                observation.update(
                    generate_alert(observation)
                )

                observations.append(observation)

                print(
                    f"{file_name} | {second}s | "
                    f"Persons: {observation['person_count']} | "
                    f"Light: {observation['light_state']} | "
                    f"Alert: {observation['alert_required']}",
                    flush=True
                )

            if not any(
                obs["person_count"] is not None
                for obs in observations
            ):
                raise ValueError("No readable video samples.")

            return {
                "file_name": file_name,
                "source_type": "SIMULATED_VIDEO",
                "duration_seconds": round(duration, 2),
                "sample_interval_seconds": 1,
                "observations": observations
            }

        finally:
            cap.release()