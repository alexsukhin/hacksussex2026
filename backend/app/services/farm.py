"""Joins readings, weather and the water calculation into what the dashboard shows."""
from datetime import date, datetime, time, timedelta

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from app import config
from app.models import Farm, Plot, Reading, Watering, WeatherDay
from app.services import agronomy
from app.services.agronomy import CROPS, LOOK_AHEAD_DAYS, SOILS, SPRINKLER_EFFICIENCY
from app.services.weather import as_weather

STALE_AFTER = timedelta(hours=26)


def get_farm(db: Session) -> Farm:
    return db.get_one(Farm, 1)


def weather_between(db: Session, farm: Farm, start: date, end: date) -> dict[date, tuple[float, float]]:
    """{day: (reference ET, rain)} for every day with complete weather."""
    if farm.lat is None:
        return {}
    rows = db.scalars(select(WeatherDay).where(WeatherDay.day.between(start, end)))
    complete = (w for w in map(as_weather, rows) if w)
    return {w.day: (agronomy.reference_et(w, farm.lat, farm.elevation or 0), w.rain) for w in complete}


def days_around(db: Session, farm: Farm, on: date) -> list[dict]:
    """The weather strip: the last nine days, today and the next four, where known."""
    if farm.lat is None:
        return []
    rows = db.scalars(
        select(WeatherDay)
        .where(WeatherDay.day.between(on - timedelta(days=9), on + timedelta(days=4)))
        .order_by(WeatherDay.day)
    )
    strip = []
    for w in filter(None, map(as_weather, rows)):
        clear = w.solar / agronomy.clear_sky_radiation(w.day, farm.lat, farm.elevation or 0)
        sky = "rain" if w.rain >= 1 else "sun" if clear > 0.7 else "mixed" if clear > 0.4 else "cloud"
        strip.append({"day": w.day, "t_max": round(w.t_max), "rain_mm": round(w.rain, 1), "sky": sky})
    return strip


def latest_readings(db: Session, until: datetime) -> dict:
    """One query for every field, instead of one query each."""
    newest = (
        select(Reading.plot_id, func.max(Reading.taken_at).label("at"))
        .where(Reading.taken_at <= until)
        .group_by(Reading.plot_id)
        .subquery()
    )
    rows = db.scalars(
        select(Reading).join(newest, and_(Reading.plot_id == newest.c.plot_id, Reading.taken_at == newest.c.at))
    )
    return {r.plot_id: r for r in rows}


def field_view(plot: Plot, reading: Reading | None, weather: dict, farm: Farm, on: date, now: datetime) -> dict:
    crop = CROPS.get(plot.crop)
    age = (on - plot.planted_on).days if plot.planted_on else None
    view = {
        "id": str(plot.id),
        "position": plot.position,
        "name": plot.name,
        "crop": plot.crop,
        "crop_label": crop.label if crop else None,
        "soil": plot.soil,
        "soil_label": SOILS[plot.soil][0] if plot.soil in SOILS else None,
        "area_ha": plot.area_ha,
        "planted_on": plot.planted_on,
        "age_days": age,
        "growth": agronomy.growth(crop, age) if crop and age is not None and agronomy.is_growing(crop, age) else None,
        "moisture": reading.moisture if reading else None,
        "light": reading.light if reading else None,
        "read_at": reading.taken_at if reading else None,
        "status": "unknown",
        "missing": [],
        "calculation": None,
    }

    if crop and age is not None and not agronomy.is_growing(crop, age):
        view["status"] = "bare"
        return view

    window = [on + timedelta(days=i) for i in range(LOOK_AHEAD_DAYS)]
    missing = view["missing"]
    if not crop:
        missing.append("which crop is growing")
    if plot.planted_on is None:
        missing.append("the planting date")
    if plot.soil not in SOILS:
        missing.append("the soil type")
    if not plot.area_ha:
        missing.append("the area")
    if reading is None:
        missing.append("a moisture reading")
    elif now - reading.taken_at > STALE_AFTER:
        missing.append("a moisture reading from the last day")
    if farm.lat is None:
        missing.append("the farm's location, for the weather")
    elif any(d not in weather for d in window):
        missing.append(f"complete weather for the next {LOOK_AHEAD_DAYS} days")
    if missing:
        return view

    advice = agronomy.advise(crop, plot.soil, age, reading.moisture, [weather[d] for d in window])
    view["status"] = advice.action
    view["calculation"] = {
        **{k: round(v, 2) if isinstance(v, float) else v for k, v in vars(advice).items() if k != "action"},
        "look_ahead_days": LOOK_AHEAD_DAYS,
        "efficiency": SPRINKLER_EFFICIENCY,
        "volume_m3": round(advice.apply_mm * plot.area_ha * 10),  # 1 mm over 1 ha is 10 m3
    }
    return view


def urgency(view: dict) -> float:
    c = view["calculation"]
    return (c["short_tonight_mm"] - c["limit_mm"]) / c["usable_mm"] if c else -9.0


def farm_view(db: Session, on: date, now: datetime) -> dict:
    farm = get_farm(db)
    weather = weather_between(db, farm, on, on + timedelta(days=LOOK_AHEAD_DAYS - 1))
    plots = db.scalars(select(Plot).order_by(Plot.position)).all()
    readings = latest_readings(db, now)
    fields = [field_view(p, readings.get(p.id), weather, farm, on, now) for p in plots]
    watered = {
        str(plot_id): mm
        for plot_id, mm in db.execute(
            select(Watering.plot_id, func.sum(Watering.mm)).where(Watering.day == on).group_by(Watering.plot_id)
        )
    }
    for f in fields:
        f["watered_mm"] = round(watered.get(f["id"], 0), 1)
    due = sorted((f for f in fields if f["status"] == "water"), key=urgency, reverse=True)
    today = weather.get(on)
    return {
        "date": on,
        "demo": config.DEMO,
        "place": farm.place,
        "fields": fields,
        "days": days_around(db, farm, on),
        "due": [f["id"] for f in due],
        "today": {"et0_mm": round(today[0], 1), "rain_mm": round(today[1], 1)} if today else None,
        "rain_ahead_mm": round(sum(r for _, r in weather.values()), 1) if len(weather) == LOOK_AHEAD_DAYS else None,
    }


def daily_moisture(db: Session, start: date, end: date) -> dict[tuple, float]:
    """{(field, "2025-07-01"): average reading}, averaged by the database as sensors report every few minutes."""
    day = func.date(Reading.taken_at)
    rows = db.execute(
        select(Reading.plot_id, day, func.avg(Reading.moisture))
        .where(Reading.taken_at.between(datetime.combine(start, time.min), end_of(end)))
        .group_by(Reading.plot_id, day)
    )
    return {(plot_id, str(d)): moisture for plot_id, d, moisture in rows}


def percent(part: int, whole: int) -> int | None:
    return round(100 * part / whole) if whole else None


def season_view(db: Session, start: date, end: date) -> dict:
    """Weekly water in and out, averaged over the cropped area, with estimates for the headline figures."""
    farm = get_farm(db)
    weather = weather_between(db, farm, start, end)
    watering = {}
    for w in db.scalars(select(Watering).where(Watering.day.between(start, end))):
        watering[w.plot_id, w.day] = watering.get((w.plot_id, w.day), 0) + w.mm

    moisture = daily_moisture(db, start, end)
    weeks: dict[date, dict] = {}
    total = {"use": 0.0, "pumped": 0.0}
    fields = []
    for plot in db.scalars(select(Plot).order_by(Plot.position)):
        crop = CROPS.get(plot.crop)
        if not (crop and plot.planted_on and plot.area_ha):
            continue
        field = {"name": plot.name, "crop_label": crop.label, "days": 0, "good_days": 0, "pumped_m3": 0.0}
        fields.append(field)
        for day, (et0, rain) in weather.items():
            age = (day - plot.planted_on).days
            if not agronomy.is_growing(crop, age):
                continue
            week = weeks.setdefault(
                day - timedelta(days=day.weekday()), {"use": 0.0, "rain": 0.0, "pumped": 0.0, "ha_days": 0.0}
            )
            use = et0 * agronomy.crop_coefficient(crop, age) * plot.area_ha
            pumped = watering.get((plot.id, day), 0) * plot.area_ha
            week["use"] += use
            week["rain"] += agronomy.effective_rain(rain, et0) * plot.area_ha
            week["pumped"] += pumped
            week["ha_days"] += plot.area_ha
            total["use"] += use
            total["pumped"] += pumped
            field["pumped_m3"] += pumped * 10  # 1 mm over 1 ha is 10 m3
            reading = moisture.get((plot.id, str(day)))
            if reading is not None and plot.soil in SOILS:
                field["days"] += 1
                field["good_days"] += agronomy.has_enough_water(crop, plot.soil, age, reading, et0)

    rows = []
    for monday, w in sorted(weeks.items()):
        days = sum(1 for d in weather if d - timedelta(days=d.weekday()) == monday)
        area = w["ha_days"] / days  # average cropped area that week
        rows.append(
            {
                "week": monday,
                "days": days,
                "crop_use_mm": round(w["use"] / area, 1),
                "rain_mm": round(w["rain"] / area, 1),
                "irrigation_mm": round(w["pumped"] * SPRINKLER_EFFICIENCY / area, 1),
            }
        )

    # The comparison: pump back every millimetre the crops use, through the same sprinklers, and ignore rain.
    baseline = total["use"] * 10 / SPRINKLER_EFFICIENCY
    pumped = total["pumped"] * 10
    avoided = baseline - pumped
    return {
        "start": start,
        "end": end,
        "weeks": rows,
        "missing_weather_days": (end - start).days + 1 - len(weather),
        "pumped_m3": round(pumped),
        "replace_all_m3": round(baseline),
        "avoided_m3": round(avoided),
        "good_days_pct": percent(sum(f["good_days"] for f in fields), sum(f["days"] for f in fields)),
        "fields": [
            {
                "name": f["name"],
                "crop_label": f["crop_label"],
                "good_days_pct": percent(f["good_days"], f["days"]),
                "pumped_m3": round(f["pumped_m3"]),
            }
            for f in fields
        ],
    }


def end_of(day: date) -> datetime:
    return datetime.combine(day, time.max)
