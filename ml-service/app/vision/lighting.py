import cv2
import numpy as np


def detect_lighting(frame, video_name):

    unknown = {
        "light_state": "UNKNOWN",
        "light_intensity": None
    }

    if frame is None or frame.size == 0:
        return unknown

    frame = cv2.resize(frame, (960, 540))

    # Analyse upper ceiling region
    ceiling = frame[:int(frame.shape[0] * 0.28), :]

    gray = cv2.cvtColor(ceiling, cv2.COLOR_BGR2GRAY)

    # Detect bright regions
    mask = cv2.inRange(gray, 225, 255)

    contours, _ = cv2.findContours(
        mask,
        cv2.RETR_EXTERNAL,
        cv2.CHAIN_APPROX_SIMPLE
    )

    intensities = []

    for contour in contours:

        area = cv2.contourArea(contour)

        if area < 15 or area > 6000:
            continue

        x, y, w, h = cv2.boundingRect(contour)

        roi = gray[y:y+h, x:x+w]

        if roi.size == 0:
            continue

        intensity = float(np.percentile(roi, 90))

        if intensity >= 230:
            intensities.append(intensity)

    return {
        "light_state": (
            "ON" if intensities else "UNKNOWN"
        ),
        "light_intensity": (
            round(max(intensities), 2)
            if intensities else None
        )
    }