import csv
from datetime import date
from pathlib import Path

import pytest

from app.services.agronomy import (
    CROPS, SOILS, Weather, advise, at_full_cover, in_summer_half, is_blight_day, crop_coefficient, effective_rain, growth, is_growing, reference_et, season_length,
    usable_water,
)

POTATO = CROPS["potatoes"]
MID_SEASON = 80
DRY_DAYS = [(4.0, 0.0)] * 3


def test_matches_fao56_worked_example_18():
    # Uccle, Brussels, 6 July. The paper gets 3.88 mm a day from these inputs.
    w = Weather(date(2025, 7, 6), 21.5, 12.3, 84, 63, 10 / 3.6, 22.07, 0)
    assert reference_et(w, 50.80, 100) == pytest.approx(3.88, abs=0.03)


def test_agrees_with_open_meteo_over_a_whole_season():
    # Open-Meteo works in hourly steps, so days differ a little. The season should not.
    path = Path(__file__).resolve().parents[1] / "data" / "weather_ely_2025.csv"
    ours, theirs = 0.0, 0.0
    for r in csv.DictReader(path.open(encoding="utf-8")):
        w = Weather(
            date.fromisoformat(r["date"]),
            *(float(r[k]) for k in ("t_max_c", "t_min_c", "rh_max_pct", "rh_min_pct", "wind_10m_ms", "solar_mj_m2", "rain_mm")),
        )
        ours += reference_et(w, 52.40, 21)
        theirs += float(r["open_meteo_et0_mm"])
    assert ours == pytest.approx(theirs, rel=0.05)


def test_crop_coefficient_follows_the_growth_stages():
    assert crop_coefficient(POTATO, 0) == 0.50
    assert crop_coefficient(POTATO, MID_SEASON) == 1.15
    assert 0.50 < crop_coefficient(POTATO, 45) < 1.15
    assert crop_coefficient(POTATO, season_length(POTATO)) == pytest.approx(0.75)
    assert is_growing(POTATO, 0) and not is_growing(POTATO, -1) and not is_growing(POTATO, season_length(POTATO))


def test_usable_water_is_soil_times_root_depth():
    assert usable_water(POTATO, "sandy_loam", MID_SEASON) == pytest.approx(130 * 0.4)


def test_light_rain_is_ignored():
    assert effective_rain(0.5, 4.0) == 0
    assert effective_rain(3.0, 4.0) == 3.0


def test_dry_soil_gets_enough_to_refill_the_roots():
    a = advise(POTATO, "sandy_loam", MID_SEASON, 60, DRY_DAYS)
    assert a.action == "water"
    assert a.short_mm == pytest.approx(0.4 * 52)
    assert a.root_mm == pytest.approx(a.short_mm)
    assert a.apply_mm == pytest.approx(a.root_mm / 0.75) and not a.more_passes


def test_one_pass_is_capped_and_tiny_passes_are_skipped():
    deep = advise(CROPS["wheat"], "silt_loam", MID_SEASON, 30, DRY_DAYS)
    assert deep.apply_mm == 30 and deep.more_passes
    tiny = advise(POTATO, "sandy_loam", MID_SEASON, 60, [(4.0, 0.0), (4.0, 17.0), (4.0, 0.0)])
    assert tiny.action == "fine" and tiny.rain_decides


def test_forecast_rain_reduces_or_cancels_watering():
    some = advise(POTATO, "sandy_loam", MID_SEASON, 45, [(4.0, 0.0), (4.0, 8.0), (4.0, 0.0)])
    assert some.action == "water" and some.root_mm == pytest.approx(some.short_mm - 8)
    lots = advise(POTATO, "sandy_loam", MID_SEASON, 60, [(4.0, 0.0), (4.0, 25.0), (4.0, 0.0)])
    assert lots.action == "fine" and lots.apply_mm == 0 and lots.rain_decides


def test_full_soil_needs_nothing_and_flooded_soil_is_flagged():
    assert advise(POTATO, "sandy_loam", 10, 100, [(1.0, 0.0)] * 3).action == "fine"
    assert advise(POTATO, "sandy_loam", MID_SEASON, 120, DRY_DAYS).action == "wet"


@pytest.mark.parametrize("crop", CROPS.values(), ids=CROPS)
@pytest.mark.parametrize("soil", SOILS)
def test_advice_never_overfills_the_soil(crop, soil):
    for age in range(0, season_length(crop), 7):
        for moisture in range(0, 101, 10):
            a = advise(crop, soil, age, moisture, DRY_DAYS)
            assert 0 <= a.root_mm <= a.short_mm + 1e-9 <= a.usable_mm + 1e-6


def test_growth_follows_the_crop_stages():
    assert growth(POTATO, 0) == (0.1, 0)
    assert growth(POTATO, 65) == (1, 0)  # full cover once development ends
    assert growth(POTATO, 115)[1] == 0 and growth(POTATO, 144)[1] > 0.9


def test_blight_days_follow_the_hutton_criteria():
    assert is_blight_day(10, 6)
    assert not is_blight_day(9.9, 24) and not is_blight_day(15, 5) and not is_blight_day(15, None)


def test_full_cover_is_the_middle_stage():
    assert [at_full_cover(POTATO, age) for age in (64, 65, 114, 115)] == [False, True, True, False]


def test_the_weekly_schedule_only_runs_in_the_summer_half():
    assert in_summer_half(date(2025, 7, 1), 52) and not in_summer_half(date(2025, 12, 1), 52)
    assert in_summer_half(date(2025, 12, 1), -35) and not in_summer_half(date(2025, 7, 1), -35)
