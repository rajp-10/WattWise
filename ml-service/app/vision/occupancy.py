import torch
from ultralytics import YOLO


class OccupancyDetector:

    def __init__(self, model_path):
        torch.set_num_threads(2)
        self.model = YOLO(model_path)

    def detect(self, frame):
        result = self.model.predict(
            source=frame,
            device="cpu",
            classes=[0],
            conf=0.25,
            imgsz=1600,
            iou=0.5,
            verbose=False
        )[0]

        person_count = len(result.boxes)

        status = (
            "OCCUPIED"
            if person_count > 0
            else "APPARENTLY_UNOCCUPIED"
        )

        return {
            "person_count": person_count,
            "occupancy_status": status,
            "annotated_frame": result.plot()
        }