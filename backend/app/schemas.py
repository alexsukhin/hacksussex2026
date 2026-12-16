from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.services.agronomy import CROPS, SOILS

CropName = Literal[tuple(CROPS)]
SoilName = Literal[tuple(SOILS)]


class ReadingIn(BaseModel):
    """The key says which field this is, so the body does not have to."""

    moisture: float = Field(ge=0, le=150, description="0 = wilting point, 100 = field capacity")
    light: int | None = Field(default=None, ge=0, le=200_000)


class ReadingOut(BaseModel):
    field: str
    moisture: float
    taken_at: datetime


class FieldIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    crop: CropName
    soil: SoilName
    area_ha: float = Field(gt=0, le=1000)
    planted_on: date


class WateringIn(BaseModel):
    mm: float = Field(gt=0, le=150)


class PlaceIn(BaseModel):
    place: str = Field(min_length=1, max_length=120)
    lat: float = Field(ge=-66, le=66)
    lon: float = Field(ge=-180, le=180)
