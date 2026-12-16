import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")

DEMO = os.getenv("GREENFIELD_MODE", "demo") != "live"

# The demo never touches a real database, whatever DATABASE_URL says.
DATABASE_URL = (
    "sqlite:///file:greenfield-demo?mode=memory&cache=shared&uri=true" if DEMO else os.getenv("DATABASE_URL") or f"sqlite:///{(ROOT / 'greenfield.db').as_posix()}"
)

CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]


def optional_number(name: str) -> float | None:
    value = os.getenv(name, "").strip()
    return float(value) if value else None


# Every farm pays different rates, so live mode has none until they are set. The demo's are examples.
WATER_PRICE_PER_M3 = 0.50 if DEMO else optional_number("WATER_PRICE_PER_M3")
PUMP_KWH_PER_M3 = 0.40 if DEMO else optional_number("PUMP_KWH_PER_M3")
POWER_PRICE_PER_KWH = 0.28 if DEMO else optional_number("POWER_PRICE_PER_KWH")
ALERT_COOLDOWN_HOURS = optional_number("ALERT_COOLDOWN_HOURS") or 12
