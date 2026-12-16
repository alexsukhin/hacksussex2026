"""Daily weather from Open-Meteo, which needs no key. https://open-meteo.com/en/docs"""
from collections import Counter
from datetime import date, datetime, timedelta
from threading import Lock

import httpx
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.models import Farm, WeatherDay, utcnow
from app.services.agronomy import Weather

REFRESH_AFTER = timedelta(hours=1)
refreshing = Lock()  # two open pages must not both save the same forecast
FIELDS = {
    "t_max": "temperature_2m_max",
    "t_min": "temperature_2m_min",
    "rh_max": "relative_humidity_2m_max",
    "rh_min": "relative_humidity_2m_min",
    "wind_10m": "wind_speed_10m_mean",
    "solar": "shortwave_radiation_sum",
    "rain": "precipitation_sum",
}


class WeatherUnavailable(Exception):
    pass


def _get(url: str, params: dict) -> dict:
    # Connections to Open-Meteo are sometimes dropped, so try a few times before telling the user.
    with httpx.Client(transport=httpx.HTTPTransport(retries=3), timeout=10) as client:
        response = client.get(url, params=params)
    response.raise_for_status()
    return response.json()


def refresh(db: Session, farm: Farm) -> None:
    with refreshing:
        db.refresh(farm)
        _refresh(db, farm)


def _refresh(db: Session, farm: Farm) -> None:
    if farm.lat is None or (farm.weather_fetched_at and utcnow() - farm.weather_fetched_at < REFRESH_AFTER):
        return
    try:
        data = _get(
            "https://api.open-meteo.com/v1/forecast",
            {
                "latitude": farm.lat,
                "longitude": farm.lon,
                "daily": ",".join(FIELDS.values()),
                "hourly": "temperature_2m,relative_humidity_2m,precipitation,precipitation_probability,cloud_cover,is_day",
                "past_days": 92,
                "forecast_days": 5,
                "timezone": "auto",
                "wind_speed_unit": "ms",
            },
        )
        days = [date.fromisoformat(d) for d in data["daily"]["time"]]
        columns = {ours: data["daily"][theirs] for ours, theirs in FIELDS.items()}
        hours = list(zip(*data["hourly"].values(), strict=True))
        offset = timedelta(seconds=data["utc_offset_seconds"])
    except (httpx.HTTPError, KeyError, ValueError) as error:
        raise WeatherUnavailable("Open-Meteo did not answer") from error

    humid = Counter(time[:10] for time, _, humidity, *_ in hours if humidity is not None and humidity >= 90)
    for i, day in enumerate(days):
        db.merge(WeatherDay(day=day, humid_hours=humid[str(day)], **{k: v[i] for k, v in columns.items()}))
    farm.elevation = data.get("elevation", farm.elevation or 0)
    farm.weather_fetched_at = utcnow()
    farm.hourly = [
        {"time": time, "utc": (datetime.fromisoformat(time) - offset).isoformat(), "temp": temp, "rain_mm": rain,
         "rain_chance": chance, "sky": hour_sky(rain, cloud, light)}
        for time, temp, _, rain, chance, cloud, light in hours
        if None not in (temp, rain, chance, cloud, light) and datetime.fromisoformat(time) - offset > utcnow() - REFRESH_AFTER
    ]
    db.commit()


def hour_sky(rain: float, cloud: float, light: int) -> str:
    if rain >= 0.2:
        return "rain"
    if cloud >= 70 or (cloud >= 30 and not light):
        return "cloud"
    return "mixed" if cloud >= 30 else "sun" if light else "moon"


def next_hours(farm: Farm) -> list[dict]:
    """The next 24 hours, starting with this one."""
    start = (utcnow() - timedelta(hours=1)).isoformat()
    return [h for h in farm.hourly or [] if h["utc"] > start][:24]


def forget(db: Session, farm: Farm) -> None:
    """Old weather belongs to the old location."""
    db.execute(delete(WeatherDay))
    farm.weather_fetched_at = farm.hourly = None


def search(query: str) -> list[dict]:
    try:
        found = _get("https://geocoding-api.open-meteo.com/v1/search", {"name": query, "count": 5})
        results = found.get("results", [])
    except (httpx.HTTPError, ValueError) as error:
        raise WeatherUnavailable("The place search did not answer") from error
    return [
        {
            "place": ", ".join(x for x in (r["name"], r.get("admin1"), r.get("country")) if x),
            "lat": r["latitude"],
            "lon": r["longitude"],
        }
        for r in results
    ]


def as_weather(row: WeatherDay | None) -> Weather | None:
    """None when anything is missing. A gap is reported to the user, never filled with a guess."""
    if row is None or any(getattr(row, f) is None for f in FIELDS):
        return None
    return Weather(day=row.day, **{f: getattr(row, f) for f in FIELDS})
