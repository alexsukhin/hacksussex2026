"""Creates the tables, the nine fields, and in demo mode a whole simulated season."""
import csv
import random
from datetime import date, datetime, time, timedelta
from uuid import UUID

from sqlalchemy import inspect, select, text

from app.config import DEMO, ROOT
from app.database import Base, SessionLocal, engine
from app.models import Farm, Plot, Reading, Watering, WeatherDay
from app.services import agronomy
from app.services.agronomy import CROPS, LOOK_AHEAD_DAYS, SPRINKLER_EFFICIENCY
from app.services.farm import weather_between

DEMO_START, DEMO_END = date(2025, 4, 1), date(2025, 9, 12)
DEMO_OPENS_ON = date(2025, 7, 1)

# position, name, crop, soil, hectares, planted
DEMO_FIELDS = [
    (1, "Long Field", "wheat", "silt_loam", 6.4, date(2025, 3, 14)),
    (2, "Church Piece", "barley", "loam", 4.1, date(2025, 3, 18)),
    (3, "Mill Ground", "potatoes", "sandy_loam", 4.8, date(2025, 4, 10)),
    (4, "Droveway", "oats", "loam", 3.9, date(2025, 3, 20)),
    (5, "Twelve Acres", "maize", "loam", 4.9, date(2025, 4, 28)),
    (6, "Fen Side", "sugar_beet", "silt_loam", 5.7, date(2025, 4, 2)),
    (7, "Home Close", "peas", "sandy_loam", 2.6, date(2025, 4, 6)),
    (8, "Windmill Hill", "rapeseed", "clay", 4.4, date(2025, 3, 16)),
    (9, "Long Drain", "field_beans", "clay", 3.5, date(2025, 3, 22)),
]


def add_new_columns() -> None:
    """create_all makes missing tables but not missing columns, so a farm set up before these would not open."""
    with engine.begin() as connection:
        for table, column, kind in (("farm", "hourly", "JSON"), ("weather_days", "humid_hours", "INTEGER")):
            if column not in {c["name"] for c in inspect(connection).get_columns(table)}:
                connection.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {kind}"))


def prepare() -> None:
    Base.metadata.create_all(engine)
    add_new_columns()
    with SessionLocal() as db:
        empty = db.scalar(select(Plot).limit(1)) is None
        if DEMO and empty:
            seed_demo(db)
        elif not DEMO:
            if empty:
                db.add_all(Plot(position=i, name=f"Field {i}") for i in range(1, 10))
            if db.get(Farm, 1) is None:
                db.add(Farm(id=1))
        db.commit()


def seed_demo(db) -> None:
    """Real weather, simulated soil. A pretend farmer follows the advice but can only water two fields a day."""
    farm = Farm(id=1, place="Ely, Cambridgeshire", lat=52.40, lon=0.26, elevation=21)
    db.add(farm)
    with open(ROOT / "backend" / "data" / "weather_ely_2025.csv", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            db.add(
                WeatherDay(
                    day=date.fromisoformat(row["date"]),
                    t_max=float(row["t_max_c"]),
                    t_min=float(row["t_min_c"]),
                    rh_max=float(row["rh_max_pct"]),
                    rh_min=float(row["rh_min_pct"]),
                    wind_10m=float(row["wind_10m_ms"]),
                    solar=float(row["solar_mj_m2"]),
                    rain=float(row["rain_mm"]),
                    humid_hours=int(row["humid_hours"]),
                )
            )
    names = ("position", "name", "crop", "soil", "area_ha", "planted_on")
    # The same ids every time, so settings a visitor is trying still fit after a restart.
    plots = [Plot(id=UUID(int=values[0]), **dict(zip(names, values, strict=True))) for values in DEMO_FIELDS]
    db.add_all(plots)
    db.flush()

    weather = weather_between(db, farm, DEMO_START, DEMO_END + timedelta(days=LOOK_AHEAD_DAYS))
    rng = random.Random(2026)
    afternoon = random.Random(13)
    short = {p.id: 12.0 + 3 * p.position % 10 for p in plots}  # mm below field capacity on day one
    solar = {w.day: w.solar for w in db.scalars(select(WeatherDay))}
    day = DEMO_START
    while day <= DEMO_END:
        et0, rain = weather[day]
        waiting, moisture_now = [], {}
        for p in plots:
            crop, age = CROPS[p.crop], (day - p.planted_on).days
            growing = agronomy.is_growing(crop, age)
            usable = agronomy.usable_water(crop, p.soil, age)
            moisture = max(2.0, min(118.0, 100 * (1 - short[p.id] / usable) + rng.gauss(0, 1.2)))
            moisture_now[p.id] = moisture
            db.add(Reading(plot_id=p.id, moisture=round(moisture, 1), taken_at=datetime.combine(day, time(6))))
            if growing:
                ahead = [weather[day + timedelta(days=i)] for i in range(LOOK_AHEAD_DAYS)]
                advice = agronomy.advise(crop, p.soil, age, moisture, ahead)
                if advice.action == "water":
                    waiting.append(((advice.short_tonight_mm - advice.limit_mm) / advice.usable_mm, p, advice))
        waiting.sort(key=lambda item: item[0], reverse=True)
        watered = {p.id: round(a.apply_mm) for _, p, a in waiting[:2]}
        for p in plots:
            crop, age = CROPS[p.crop], (day - p.planted_on).days
            kc = agronomy.crop_coefficient(crop, age) if agronomy.is_growing(crop, age) else 0.15  # bare soil
            if p.id in watered:
                db.add(Watering(plot_id=p.id, day=day, mm=watered[p.id]))
            # A second reading after lunch, when the sun is strongest. A clear June day brings about 30 MJ per m2.
            later = moisture_now[p.id] - 50 * et0 * kc / agronomy.usable_water(crop, p.soil, age)
            uv = round(1200 * solar[day] / 30 * afternoon.uniform(0.94, 1.06))
            db.add(Reading(plot_id=p.id, moisture=round(max(2.0, later), 1), light=uv, taken_at=datetime.combine(day, time(13))))
            change = et0 * kc - agronomy.effective_rain(rain, et0) - watered.get(p.id, 0) * SPRINKLER_EFFICIENCY
            usable = agronomy.usable_water(crop, p.soil, age)
            short[p.id] = min(0.95 * usable, max(-0.15 * usable, short[p.id] + change))
            if short[p.id] < 0:
                short[p.id] *= 0.4  # anything above field capacity drains within a few days
        day += timedelta(days=1)
