from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.services.agronomy import CROPS, SOILS

CropName = Literal[(*CROPS, "other")]
SoilName = Literal[tuple(SOILS)]


class ReadingIn(BaseModel):
    """The key says which field this is, so the body does not have to."""

    moisture: float = Field(ge=0, le=150, description="0 = wilting point, 100 = field capacity")
    light: int | None = Field(default=None, ge=0, le=65_535, description="raw VEML6070 UV counts")


class ReadingOut(BaseModel):
    field: str
    moisture: float
    taken_at: datetime


class FieldIn(BaseModel):
    """All of a field's settings. None clears one."""

    id: UUID
    name: str = Field(min_length=1, max_length=60)
    crop: CropName | None
    soil: SoilName | None
    area_ha: float | None = Field(gt=0, le=1000)
    planted_on: date | None


FieldsIn = Annotated[list[FieldIn], Field(min_length=1, max_length=9)]


class WateringIn(BaseModel):
    mm: float = Field(gt=0, le=150)


class PlaceIn(BaseModel):
    place: str = Field(min_length=1, max_length=120)
    lat: float = Field(ge=-66, le=66)
    lon: float = Field(ge=-180, le=180)
