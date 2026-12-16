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
    assert len(statements) <= 9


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


def test_savings_are_against_a_weekly_schedule_on_the_same_days(client):
    s = client.get("/api/season").json()
    assert s["missing_weather_days"] == 0 and s["weekly_schedule_mm"] == 25
    assert s["saved_m3"] == pytest.approx(s["schedule_m3"] - s["compared_m3"], abs=1)
    assert s["compared_m3"] < s["pumped_m3"]  # watering before full cover is not held against the schedule
    maize = s["fields"][4]
    assert maize["saved_m3"] is None  # not at full cover by 1 July, so there is nothing to compare


@pytest.mark.parametrize("days, start, daily, bars", [(7, "2025-06-25", True, 7), (30, "2025-06-02", True, 30)])
def test_short_periods_are_shown_by_day(client, days, start, daily, bars):
    s = client.get(f"/api/season?days={days}").json()
    assert (s["start"], s["daily"], len(s["bars"])) == (start, daily, bars)


def test_headline_figures_cover_the_chosen_period(client):
    season, month = (client.get(f"/api/season?days={d}").json() for d in (366, 30))
    assert season["daily"] is False and month["pumped_m3"] < season["pumped_m3"]
    assert 0 < season["good_days_pct"] <= 100 and len(season["fields"]) == 9
    assert sum(f["pumped_m3"] for f in season["fields"]) == pytest.approx(season["pumped_m3"], abs=9)


def test_every_crop_has_a_note_and_uv_is_shown_but_not_used(client):
    options = client.get("/api/options").json()
    assert options["notes"].keys() == options["crops"].keys()
    field = client.get("/api/farm").json()["fields"][0]
    assert field["uv_peak"] > 0
    with SessionLocal() as db:
        reading = db.scalar(select(Reading).where(Reading.light == field["uv_peak"]).limit(1))
        reading.light = 60000
        db.commit()
    assert client.get("/api/farm").json()["fields"][0]["calculation"] == field["calculation"]


def test_blight_warning_needs_two_risky_days_and_potatoes(client):
    farms = [client.get(f"/api/farm?on=2025-{day}").json() for day in ("05-10", "07-20")]
    assert not any(f["blight_risk"] for f in farms[0]["fields"])
    assert [f["crop"] for f in farms[1]["fields"] if f["blight_risk"]] == ["potatoes"]


def test_parallel_requests_all_get_the_right_answer(client):
    """One SQLite connection shared by every thread used to mix up answers and crash the server."""
    urls = [f"/api/{page}?on=2025-06-{day:02}" for day in range(1, 21) for page in ("farm", "season")]
    alone = [client.get(u).json() for u in urls]
    with ThreadPoolExecutor(12) as pool:
        assert list(pool.map(lambda u: client.get(u).json(), urls * 3)) == alone * 3


def settings(client):
    """The first three fields as the page would send them back."""
    names = ("id", "name", "crop", "soil", "area_ha", "planted_on")
    return [{n: f[n] for n in names} for f in client.get("/api/farm").json()["fields"][:3]]


def test_visitors_can_try_settings_in_the_demo_without_changing_it(client):
    before = client.get("/api/farm").json()
    changed = [{**f, "crop": "maize", "planted_on": "2025-05-01"} for f in settings(client)]
    changed[2] = {**changed[2], "crop": None, "soil": None, "area_ha": None, "planted_on": None}
    tried = client.post("/api/farm", json=changed).json()["fields"]
    assert [f["crop"] for f in tried[:3]] == ["maize", "maize", None]
    assert tried[0]["calculation"]["kc"] != before["fields"][0]["calculation"]["kc"] and tried[2]["status"] == "unknown"
    assert client.get("/api/farm").json() == before
    assert client.put("/api/fields", json=changed).status_code == 403


def test_editing_several_fields_is_all_or_nothing(client, monkeypatch):
    original = settings(client)
    monkeypatch.setattr(config, "DEMO", False)
    changed = [{**f, "crop": "other"} for f in original]
    stranger = {**changed[0], "id": "00000000-0000-0000-0000-000000000000"}

    def crops():
        with SessionLocal() as db:
            return list(db.scalars(select(Plot.crop).order_by(Plot.position)))[:3]

    assert client.put("/api/fields", json=[*changed, stranger]).status_code == 404
    assert client.put("/api/fields", json=[{**original[0], "crop": "triffids"}]).status_code == 422
    assert crops() == [f["crop"] for f in original]
    assert client.put("/api/fields", json=changed).status_code == 204
    assert crops() == ["other"] * 3
    assert client.put("/api/fields", json=original).status_code == 204
    assert crops() == [f["crop"] for f in original]


def test_other_sites_are_not_allowed_by_default(client):
    r = client.get("/api/farm", headers={"Origin": "https://example.com"})
    assert "access-control-allow-origin" not in r.headers
