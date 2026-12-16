"""How much water does a crop need? The FAO-56 method, with no web or database code.

Source for everything marked "FAO-56": Allen, Pereira, Raes and Smith (1998), Crop evapotranspiration,
FAO Irrigation and Drainage Paper 56, https://www.fao.org/4/x0490e/x0490e00.htm
"""
import math
from dataclasses import dataclass
from datetime import date

LOOK_AHEAD_DAYS = 3  # our choice: today and the next two days, where rain forecasts are most useful

# Share of sprinkler water that reaches the roots. FAO Irrigation Water Management Training Manual 4, Table 8.
SPRINKLER_EFFICIENCY = 0.75

# Our choices, so the advice is something a farm can act on: moving a sprinkler for a few millimetres is not
# worth it, and much more than 30 mm at once tends to run off or drain away.
SMALLEST_PASS_MM = 5
LARGEST_PASS_MM = 30

# Our choice, in percent of field capacity. A little over 100 is normal sensor noise after rain.
TOO_WET = 110

# The comparison for savings: watering by the calendar, whatever the weather. Trials near Dundee put a potato crop's
# typical summer need at about 25 mm a week, but only once it covers the ground, so it is only used then.
# https://www.fwi.co.uk/arable/growers-encouraged-to-make-plans-for-irrigation
WEEKLY_SCHEDULE_MM = 25

# Our choice. Young roots are shallower, but they also draw on moist soil just below them.
STARTING_ROOT_DEPTH_M = 0.3


@dataclass(frozen=True)
class Crop:
    label: str
    kc: tuple[float, float, float]  # start, middle, end. FAO-56 Table 12
    stages: tuple[int, int, int, int]  # days: initial, development, middle, late. FAO-56 Table 11
    root_depth_m: float  # FAO-56 Table 22, shallow end of the range, as it advises for scheduling
    p: float  # share of usable water a crop can take before it suffers. FAO-56 Table 22


SPRING_CEREAL = (20, 25, 60, 30)  # Barley/oats/wheat, March/April
CROPS = {
    "wheat": Crop("Wheat", (0.30, 1.15, 0.25), SPRING_CEREAL, 1.0, 0.55),
    "barley": Crop("Barley", (0.30, 1.15, 0.25), SPRING_CEREAL, 1.0, 0.55),
    "oats": Crop("Oats", (0.30, 1.15, 0.25), SPRING_CEREAL, 1.0, 0.55),
    "potatoes": Crop("Potatoes", (0.50, 1.15, 0.75), (30, 35, 50, 30), 0.4, 0.35),  # April, Europe
    # Table 12 gives 1.0 to 1.15 and uses the lower value for rain-fed crops. Table 11 has no rapeseed row,
    # so the spring cereal stages are borrowed.
    "rapeseed": Crop("Rapeseed", (0.35, 1.00, 0.35), SPRING_CEREAL, 1.0, 0.60),
    "sugar_beet": Crop("Sugar beet", (0.35, 1.20, 0.70), (50, 40, 50, 40), 0.7, 0.55),  # April, Idaho
    "field_beans": Crop("Field beans", (0.50, 1.15, 0.30), (20, 30, 35, 15), 0.5, 0.45),  # March/April
    "peas": Crop("Peas", (0.50, 1.15, 1.10), (15, 25, 35, 15), 0.6, 0.35),  # fresh peas, Europe
    "maize": Crop("Maize", (0.30, 1.20, 0.60), (30, 40, 50, 30), 1.0, 0.55),  # April, Spain
}

# Usable water in mm per metre of soil depth: the middle of each range in FAO-56 Table 19.
SOILS = {
    "sand": ("Sand", 80),
    "loamy_sand": ("Loamy sand", 90),
    "sandy_loam": ("Sandy loam", 130),
    "loam": ("Loam", 155),
    "silt_loam": ("Silt loam", 160),
    "clay": ("Clay", 160),
}


@dataclass(frozen=True)
class Weather:
    day: date
    t_max: float
    t_min: float
    rh_max: float
    rh_min: float
    wind_10m: float  # m/s
    solar: float  # MJ per m2 per day
    rain: float  # mm


def saturation_vapour_pressure(t: float) -> float:
    return 0.6108 * math.exp(17.27 * t / (t + 237.3))  # eq. 11


def clear_sky_radiation(day: date, latitude: float, elevation_m: float) -> float:
    """Sunshine a cloudless day would bring, in MJ per m2."""
    phi = math.radians(latitude)
    angle = 2 * math.pi * day.timetuple().tm_yday / 365
    distance = 1 + 0.033 * math.cos(angle)  # eq. 23
    tilt = 0.409 * math.sin(angle - 1.39)  # eq. 24
    sunset = math.acos(max(-1, min(1, -math.tan(phi) * math.tan(tilt))))  # eq. 25
    ra = (  # eq. 21
        24 * 60 / math.pi * 0.0820 * distance
        * (sunset * math.sin(phi) * math.sin(tilt) + math.cos(phi) * math.cos(tilt) * math.sin(sunset))
    )
    return (0.75 + 2e-5 * elevation_m) * ra  # eq. 37


def reference_et(w: Weather, latitude: float, elevation_m: float) -> float:
    """Water a short, well-watered lawn would use, in mm a day. FAO Penman-Monteith, eq. 6."""
    t = (w.t_max + w.t_min) / 2
    pressure = 101.3 * ((293 - 0.0065 * elevation_m) / 293) ** 5.26  # eq. 7
    gamma = 0.000665 * pressure  # eq. 8
    slope = 4098 * saturation_vapour_pressure(t) / (t + 237.3) ** 2  # eq. 13
    e_max, e_min = saturation_vapour_pressure(w.t_max), saturation_vapour_pressure(w.t_min)
    es = (e_max + e_min) / 2  # eq. 12
    ea = (e_min * w.rh_max / 100 + e_max * w.rh_min / 100) / 2  # eq. 17
    u2 = w.wind_10m * 4.87 / math.log(67.8 * 10 - 5.42)  # eq. 47

    clear_sky = clear_sky_radiation(w.day, latitude, elevation_m)
    cloud = 1.35 * min(w.solar / clear_sky, 1) - 0.35
    longwave = (  # eq. 39
        4.903e-9 * ((w.t_max + 273.16) ** 4 + (w.t_min + 273.16) ** 4) / 2 * (0.34 - 0.14 * math.sqrt(ea)) * cloud
    )
    net_radiation = 0.77 * w.solar - longwave  # eqs. 38 and 40

    energy = 0.408 * slope * net_radiation
    air = gamma * 900 / (t + 273) * u2 * (es - ea)
    return max(0.0, (energy + air) / (slope + gamma * (1 + 0.34 * u2)))


def season_length(crop: Crop) -> int:
    return sum(crop.stages)


def is_growing(crop: Crop, age: int) -> bool:
    return 0 <= age < season_length(crop)


def crop_coefficient(crop: Crop, age: int) -> float:
    """Straight lines between the three Table 12 values, as in FAO-56 figure 34."""
    start, middle, end = crop.kc
    initial, development, mid, late = crop.stages
    if age < initial:
        return start
    if age < initial + development:
        return start + (middle - start) * (age - initial) / development
    if age < initial + development + mid:
        return middle
    return middle + (end - middle) * min(1, (age - initial - development - mid) / late)


def growth(crop: Crop, age: int) -> tuple[float, float]:
    """(ground covered, ripeness), each 0 to 1, from the Table 11 stages. Only for drawing the crop."""
    initial, development, mid, late = crop.stages
    cover = 0.1 + 0.9 * max(0, age - initial) / development
    ripe = (age - initial - development - mid) / late
    return round(min(1, cover), 2), round(min(1, max(0, ripe)), 2)


def at_full_cover(crop: Crop, age: int) -> bool:
    """FAO-56's middle stage: the crop covers the ground and has not begun to ripen."""
    initial, development, mid, _ = crop.stages
    return 0 <= age - initial - development < mid


def in_summer_half(day: date, lat: float) -> bool:
    """April to September in the north, the rest of the year in the south. Nobody waters by the calendar in winter."""
    return (4 <= day.month <= 9) == (lat >= 0)


def is_blight_day(t_min: float | None, humid_hours: int | None) -> bool:
    """Two of these in a row meet the Hutton Criteria, Britain's potato blight warning.
    https://archive.ahdb.org.uk/knowledge-library/late-blight-disease-and-its-management-in-potatoes"""
    return t_min is not None and humid_hours is not None and t_min >= 10 and humid_hours >= 6


def root_depth(crop: Crop, age: int) -> float:
    """Grows in a straight line until the middle of the season."""
    grown = min(1, max(0, age) / (crop.stages[0] + crop.stages[1]))
    return STARTING_ROOT_DEPTH_M + (crop.root_depth_m - STARTING_ROOT_DEPTH_M) * grown


def usable_water(crop: Crop, soil: str, age: int) -> float:
    """Water between field capacity and wilting point in the root zone, in mm. Eq. 82."""
    return SOILS[soil][1] * root_depth(crop, age)


def effective_rain(rain: float, et0: float) -> float:
    """FAO-56 chapter 8: rain under about 0.2 x ET0 evaporates before it reaches the roots."""
    return rain if rain >= 0.2 * et0 else 0.0


def stress_limit(crop: Crop, usable: float, use_today: float) -> float:
    """How short of full the soil can get before the crop suffers, in mm."""
    p = min(0.8, max(0.1, crop.p + 0.04 * (5 - use_today)))  # Table 22, footnote 2
    return p * usable  # eq. 83


def has_enough_water(crop: Crop, soil: str, age: int, moisture: float, et0: float) -> bool:
    """Neither short enough to suffer nor too wet, at the time of the reading."""
    usable = usable_water(crop, soil, age)
    short = (1 - moisture / 100) * usable
    return moisture <= TOO_WET and short <= stress_limit(crop, usable, et0 * crop_coefficient(crop, age))


@dataclass(frozen=True)
class Advice:
    action: str  # water, fine or wet
    usable_mm: float  # what the root zone can hold
    short_mm: float  # how far below full it is now
    limit_mm: float  # how short it can get before the crop suffers
    et0_mm: float  # today
    kc: float  # today
    crop_use_mm: float  # over the look-ahead
    rain_mm: float  # forecast over the look-ahead, counted rain only
    short_tonight_mm: float  # expected shortfall at the end of today
    daily: list[dict]  # crop use and rain for each look-ahead day
    root_mm: float  # water the roots need
    apply_mm: float  # water to pump in one pass, allowing for sprinkler losses
    more_passes: bool  # one pass will not fill the soil
    rain_decides: bool  # it would need water if the forecast rain did not come
    days_left: int | None  # days until the limit at today's rate with no rain


def advise(crop: Crop, soil: str, age: int, moisture: float, forecast: list[tuple[float, float]]) -> Advice:
    """forecast is [(reference ET, rain)] for each look-ahead day, starting today."""
    usable = usable_water(crop, soil, age)
    short = max(0.0, (1 - moisture / 100) * usable)  # a reading over 100 is wetter than field capacity
    et0, kc = forecast[0][0], crop_coefficient(crop, age)
    daily = [
        {"crop_use_mm": round(e * crop_coefficient(crop, age + i), 1), "rain_mm": round(r, 1),
         "useful_rain_mm": round(effective_rain(r, e), 1)}
        for i, (e, r) in enumerate(forecast)
    ]
    use_today = et0 * kc
    rain = sum(effective_rain(r, e) for e, r in forecast)

    limit = stress_limit(crop, usable, use_today)
    tonight = short + use_today - effective_rain(forecast[0][1], et0)

    wet = moisture > TOO_WET
    reaches_limit = not wet and tonight > limit
    need = max(0.0, short - rain)  # fill the soil but leave room for the rain
    due = reaches_limit and need >= SMALLEST_PASS_MM
    pumped = min(need / SPRINKLER_EFFICIENCY, LARGEST_PASS_MM) if due else 0.0
    return Advice(
        action="wet" if wet else "water" if due else "fine",
        usable_mm=usable,
        short_mm=short,
        limit_mm=limit,
        et0_mm=et0,
        kc=kc,
        crop_use_mm=sum(d["crop_use_mm"] for d in daily),
        rain_mm=rain,
        short_tonight_mm=max(0.0, tonight),
        daily=daily,
        root_mm=need if due else 0.0,
        apply_mm=pumped,
        more_passes=due and need / SPRINKLER_EFFICIENCY > LARGEST_PASS_MM,
        rain_decides=reaches_limit and not due,
        days_left=int((limit - short) / use_today) if use_today > 0.05 and limit > short else None,
    )
