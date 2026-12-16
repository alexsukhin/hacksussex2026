from datetime import date, datetime, time, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app import config
from app.database import get_db
from app.growing_notes import NOTES
from app.models import Plot, Watering, utcnow
from app.schemas import FieldsIn, PlaceIn, WateringIn
from app.seed import DEMO_END, DEMO_OPENS_ON, DEMO_START
from app.services import weather
from app.services.agronomy import CROPS, SOILS
from app.services.farm import farm_view, get_farm, season_view

router = APIRouter(prefix="/api", tags=["dashboard"])


def live_only():
    if config.DEMO:
        raise HTTPException(403, "The demo is read-only. Start with --live to use your own fields.")


def find_field(field_id: UUID, db: Session = Depends(get_db)) -> Plot:
    plot = db.get(Plot, field_id)
    if plot is None:
        raise HTTPException(404, "No such field")
    return plot


@router.get("/options")
def options():
    return {
        "demo": config.DEMO,
        "first_day": DEMO_START if config.DEMO else None,
        "last_day": DEMO_END if config.DEMO else None,
        "opens_on": DEMO_OPENS_ON if config.DEMO else date.today(),
        "water_price_per_m3": config.WATER_PRICE_PER_M3,
        "pump_kwh_per_m3": config.PUMP_KWH_PER_M3,
        "power_price_per_kwh": config.POWER_PRICE_PER_KWH,
        "notes": {k: {"uv_guide": uv, "tip": tip} for k, (uv, tip) in NOTES.items()},
        "crops": {k: c.label for k, c in CROPS.items()} | {"other": "Other crop"},
        "soils": {k: label for k, (label, _) in SOILS.items()},
    }


def demo_morning(day: date) -> datetime:
    return datetime.combine(day, time(6))  # when the demo's sensors report


def change_fields(db: Session, fields: FieldsIn) -> None:
    for new in fields:
        plot = find_field(new.id, db)
        for name, value in new.model_dump(exclude={"id"}).items():
            setattr(plot, name, value)


@router.get("/farm")
def get_farm_day(on: date | None = None, db: Session = Depends(get_db)):
    if config.DEMO:
        day = min(max(on or DEMO_OPENS_ON, DEMO_START), DEMO_END)
        return {**farm_view(db, day, demo_morning(day)), "weather_problem": None}
    farm, problem = get_farm(db), None
    try:
        weather.refresh(db, farm)
    except weather.WeatherUnavailable as error:
        result = "the forecast may be out of date" if farm.weather_fetched_at else "there is no forecast yet"
        problem = f"{error}, so {result}. GreenField will keep trying."
    return {**farm_view(db, date.today(), utcnow()), "weather_problem": problem}


@router.get("/season")
def get_season(on: date | None = None, days: int = Query(366, ge=7, le=366), db: Session = Depends(get_db)):
    if config.DEMO:
        end = min(max(on or DEMO_OPENS_ON, DEMO_START), DEMO_END)
        return season_view(db, max(DEMO_START, end - timedelta(days=days - 1)), end)
    end = date.today()
    return season_view(db, end - timedelta(days=days - 1), end)


@router.post("/farm")
def try_fields(fields: FieldsIn, on: date | None = None, db: Session = Depends(get_db)):
    """The demo with a visitor's own field settings. They live in the visitor's browser and are never saved here."""
    if not config.DEMO:
        raise HTTPException(403, "Only the demo can try settings without saving them")
    change_fields(db, fields)
    view = get_farm_day(on, db)
    db.rollback()
    return view


@router.put("/fields", status_code=204, dependencies=[Depends(live_only)])
def edit_fields(fields: FieldsIn, db: Session = Depends(get_db)):
    change_fields(db, fields)  # all or none: nothing is saved if one field is unknown
    db.commit()


@router.post("/fields/{field_id}/waterings", status_code=204, dependencies=[Depends(live_only)])
def log_watering(body: WateringIn, plot: Plot = Depends(find_field), db: Session = Depends(get_db)):
    db.add(Watering(plot_id=plot.id, day=date.today(), mm=body.mm))
    db.commit()


@router.get("/places", dependencies=[Depends(live_only)])
def find_place(q: str = Query(min_length=2, max_length=80)):
    try:
        return weather.search(q)
    except weather.WeatherUnavailable as error:
        raise HTTPException(502, str(error)) from error


@router.put("/place", status_code=204, dependencies=[Depends(live_only)])
def set_place(body: PlaceIn, db: Session = Depends(get_db)):
    farm = get_farm(db)
    farm.place, farm.lat, farm.lon, farm.elevation = body.place, body.lat, body.lon, None
    weather.forget(db, farm)
    db.commit()
