from datetime import date, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app import config
from app.database import get_db
from app.models import Plot, Watering, utcnow
from app.schemas import FieldIn, PlaceIn, WateringIn
from app.seed import DEMO_END, DEMO_OPENS_ON, DEMO_START
from app.services import weather
from app.services.agronomy import CROPS, SOILS
from app.services.farm import end_of, farm_view, get_farm, season_view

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
        "crops": {k: c.label for k, c in CROPS.items()},
        "soils": {k: label for k, (label, _) in SOILS.items()},
    }


@router.get("/farm")
def get_farm_day(on: date | None = None, db: Session = Depends(get_db)):
    if config.DEMO:
        day = min(max(on or DEMO_OPENS_ON, DEMO_START), DEMO_END)
        return {**farm_view(db, day, end_of(day)), "weather_problem": None}
    problem = None
    try:
        weather.refresh(db, get_farm(db), date.today())
    except weather.WeatherUnavailable as error:
        problem = f"{error}, so the forecast may be out of date."
    return {**farm_view(db, date.today(), utcnow()), "weather_problem": problem}


@router.get("/season")
def get_season(on: date | None = None, days: int = Query(90, ge=7, le=366), db: Session = Depends(get_db)):
    if config.DEMO:
        end = min(max(on or DEMO_OPENS_ON, DEMO_START), DEMO_END)
        return season_view(db, DEMO_START, end)
    end = date.today()
    return season_view(db, end - timedelta(days=days - 1), end)


@router.put("/fields/{field_id}", status_code=204, dependencies=[Depends(live_only)])
def edit_field(body: FieldIn, plot: Plot = Depends(find_field), db: Session = Depends(get_db)):
    for name, value in body.model_dump().items():
        setattr(plot, name, value)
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
