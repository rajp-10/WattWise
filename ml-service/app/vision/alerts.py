def generate_alert(observation):

    vacant = observation.get("vacancy_confirmed", False)
    light_state = observation.get("light_state")

    if vacant and light_state == "ON":

        return {
            "alert_required": True,
            "alert_type": "UNOCCUPIED_LIGHTING",
            "severity": "MEDIUM",
            "message": (
                "Potential energy wastage: "
                "room appears vacant while lighting is ON."
            ),
            "suggested_action": (
                "Check room and switch off unnecessary lights."
            )
        }

    return {
        "alert_required": False,
        "alert_type": None,
        "severity": None,
        "message": None,
        "suggested_action": None
    }