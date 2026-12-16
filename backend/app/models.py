import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, Date, DateTime, Float, ForeignKey, Index, Integer, JSON, String, Uuid

from app.database import Base


def utcnow():
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Plot(Base):
    __tablename__ = "fields"
    id = Column(Uuid, primary_key=True, default=uuid.uuid4)
    position = Column(Integer, nullable=False, unique=True)  # place on the plan, 1 to 9
    name = Column(String(60), nullable=False)
    crop = Column(String(20))
    soil = Column(String(20))
    area_ha = Column(Float)
    planted_on = Column(Date)
    key_hash = Column(String(64), unique=True)
    last_alert = Column(DateTime)


class Reading(Base):
    """Moisture is the share of usable soil water left: 0 = wilting point, 100 = field capacity."""

    __tablename__ = "field_readings"
    id = Column(Uuid, primary_key=True, default=uuid.uuid4)
    plot_id = Column(Uuid, ForeignKey("fields.id"), nullable=False)
    moisture = Column(Float, nullable=False)
    light = Column(Integer)  # raw UV counts from a VEML6070, not lux
    taken_at = Column(DateTime, nullable=False, default=utcnow)
    __table_args__ = (Index("ix_reading_plot_time", "plot_id", "taken_at"),)


class Watering(Base):
    __tablename__ = "waterings"
    id = Column(Uuid, primary_key=True, default=uuid.uuid4)
    plot_id = Column(Uuid, ForeignKey("fields.id"), nullable=False)
    day = Column(Date, nullable=False, index=True)
    mm = Column(Float, nullable=False)


class WeatherDay(Base):
    __tablename__ = "weather_days"
    day = Column(Date, primary_key=True)
    t_max = Column(Float)
    t_min = Column(Float)
    rh_max = Column(Float)
    rh_min = Column(Float)
    wind_10m = Column(Float)
    solar = Column(Float)
    rain = Column(Float)
    humid_hours = Column(Integer)  # hours at 90% relative humidity or more, for blight


class Farm(Base):
    __tablename__ = "farm"
    id = Column(Integer, primary_key=True, default=1)
    place = Column(String(120))
    lat = Column(Float)
    lon = Column(Float)
    elevation = Column(Float)
    weather_fetched_at = Column(DateTime)
    hourly = Column(JSON)  # the forecast hour by hour, in UTC
