from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, select

from app import config
from app.database import SessionLocal, engine
from app.keys import hash_key
from app.main import app
from app.models import Plot, Reading

KEY = "test-key-for-field-three-only"


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        with SessionLocal() as db:
            db.scalar(select(Plot).where(Plot.position == 3)).key_hash = hash_key(KEY)
            db.commit()
        yield c


def test_demo_farm_shows_its_working(client):
    farm = client.get("/api/farm").json()
    assert farm["demo"] is True and len(farm["fields"]) == 9
    for f in farm["fields"]:
        assert f["calculation"] or f["missing"] or f["status"] == "bare"


def test_farm_uses_the_same_number_of_queries_for_any_number_of_readings(client):
    statements = []
    listen = lambda conn, cursor, statement, *rest: statements.append(statement)
    event.listen(engine, "before_cursor_execute", listen)
    client.get("/api/farm")
    event.remove(engine, "before_cursor_execute", listen)
    assert len(statements) <= 6


def test_missing_inputs_are_named_not_guessed(client):
    with SessionLocal() as db:
        plot = db.scalar(select(Plot).where(Plot.position == 5))
        plot.soil = None
        db.commit()
    field = client.get("/api/farm").json()["fields"][4]
    assert field["status"] == "unknown" and field["calculation"] is None
    assert field["missing"] == ["the soil type"]
    with SessionLocal() as db:
        db.scalar(select(Plot).where(Plot.position == 5)).soil = "loam"
        db.commit()


def test_readings_need_a_known_key(client):
    assert client.post("/readings", json={"moisture": 50}).status_code == 422
    assert client.post("/readings", json={"moisture": 50}, headers={"X-API-Key": "x" * 43}).status_code == 401


def test_a_key_only_writes_to_its_own_field(client):
    r = client.post("/readings", json={"moisture": 50, "light": 300}, headers={"X-API-Key": KEY})
    assert r.status_code == 201 and r.json()["field"] == "Mill Ground"
    with SessionLocal() as db:
        newest = db.scalar(select(Reading).order_by(Reading.taken_at.desc()))
        assert db.get(Plot, newest.plot_id).position == 3


@pytest.mark.parametrize("body", [{"moisture": -1}, {"moisture": 151}, {"moisture": "wet"}, {"moisture": 5, "light": -3}, {}])
def test_bad_readings_are_rejected(client, body):
    assert client.post("/readings", json=body, headers={"X-API-Key": KEY}).status_code == 422


def test_demo_is_read_only(client):
    field = client.get("/api/farm").json()["fields"][0]["id"]
    assert client.post(f"/api/fields/{field}/waterings", json={"mm": 10}).status_code == 403


def test_season_estimate_uses_the_same_calculation(client):
    s = client.get("/api/season").json()
    assert s["avoided_m3"] == pytest.approx(s["replace_all_m3"] - s["pumped_m3"], abs=1)
    assert s["missing_weather_days"] == 0


def test_headline_figures_cover_the_chosen_period(client):
    season, month = (client.get(f"/api/season?days={d}").json() for d in (366, 30))
    assert month["start"] == "2025-06-02" and month["avoided_m3"] < season["avoided_m3"]
    assert 0 < season["good_days_pct"] <= 100 and len(season["fields"]) == 9
    assert sum(f["pumped_m3"] for f in season["fields"]) == pytest.approx(season["pumped_m3"], abs=9)


def test_parallel_requests_all_get_the_right_answer(client):
    """One SQLite connection shared by every thread used to mix up answers and crash the server."""
    urls = [f"/api/{page}?on=2025-06-{day:02}" for day in range(1, 21) for page in ("farm", "season")]
    alone = [client.get(u).json() for u in urls]
    with ThreadPoolExecutor(12) as pool:
        assert list(pool.map(lambda u: client.get(u).json(), urls * 3)) == alone * 3


def test_editing_a_field_in_live_mode(client, monkeypatch):
    monkeypatch.setattr(config, "DEMO", False)
    with SessionLocal() as db:
        plot = db.scalar(select(Plot).where(Plot.position == 9))
        field_id = plot.id
    body = {"name": "<b>East</b>", "crop": "oats", "soil": "clay", "area_ha": 2, "planted_on": "2025-04-01"}
    assert client.put(f"/api/fields/{field_id}", json=body).status_code == 204
    assert client.put(f"/api/fields/{field_id}", json={**body, "crop": "triffids"}).status_code == 422
    with SessionLocal() as db:
        assert db.get(Plot, field_id).crop == "oats"


def test_other_sites_are_not_allowed_by_default(client):
    r = client.get("/api/farm", headers={"Origin": "https://example.com"})
    assert "access-control-allow-origin" not in r.headers
