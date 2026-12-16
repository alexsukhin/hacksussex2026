from datetime import timedelta

from fastapi import APIRouter, BackgroundTasks, Depends
from sqlalchemy.orm import Session

from app import config
from app.database import get_db
from app.keys import sensor_field
from app.models import Plot, Reading, utcnow
from app.schemas import ReadingIn, ReadingOut
from app.services.alerts import send_alert
from app.services.farm import field_view, get_farm, weather_between
from app.services.agronomy import LOOK_AHEAD_DAYS

router = APIRouter(tags=["sensors"])


@router.post("/readings", response_model=ReadingOut, status_code=201)
def add_reading(
    body: ReadingIn,
    tasks: BackgroundTasks,
    plot: Plot = Depends(sensor_field),
    db: Session = Depends(get_db),
):
    reading = Reading(plot_id=plot.id, moisture=body.moisture, light=body.light)
    db.add(reading)
    db.commit()

    now = utcnow()
    cooled = plot.last_alert is None or now - plot.last_alert > timedelta(hours=config.ALERT_COOLDOWN_HOURS)
    if cooled:
        farm, today = get_farm(db), now.date()
        weather = weather_between(db, farm, today, today + timedelta(days=LOOK_AHEAD_DAYS - 1))
        view = field_view(plot, reading, weather, farm, today, now)
        if view["status"] in ("water", "wet"):
            plot.last_alert = now
            db.commit()
        if view["status"] == "wet":
            tasks.add_task(
                send_alert,
                f"{plot.name} is too wet",
                f"{view['crop_label']}. The sensor reads {reading.moisture:.0f}%, more than the soil can keep. Do not water.",
            )
        elif view["status"] == "water":
            c = view["calculation"]
            tasks.add_task(
                send_alert,
                f"{plot.name} needs {c['apply_mm']:.0f} mm of water",
                f"{view['crop_label']}. The soil is {c['short_mm']:.0f} mm short of full, and about "
                f"{c['rain_mm']:.0f} mm of useful rain is forecast in the next {LOOK_AHEAD_DAYS} days.",
            )
    return ReadingOut(field=plot.name, moisture=reading.moisture, taken_at=reading.taken_at)
