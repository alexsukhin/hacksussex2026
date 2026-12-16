from datetime import datetime, timedelta
from types import SimpleNamespace

from app.models import utcnow
from app.services import weather


def test_next_hours_start_with_this_one():
    this_hour = utcnow().replace(minute=0, second=0, microsecond=0)
    hourly = [{"utc": (this_hour + timedelta(hours=i)).isoformat()} for i in range(-3, 40)]
    hours = weather.next_hours(SimpleNamespace(hourly=hourly))
    assert len(hours) == 24 and datetime.fromisoformat(hours[0]["utc"]) == this_hour
    assert weather.next_hours(SimpleNamespace(hourly=None)) == []
