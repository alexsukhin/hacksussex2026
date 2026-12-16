# GreenField

GreenField works out which fields need water today, how much, and why. Soil sensors post moisture readings, the server combines them with the weather forecast, and the page shows the answer with the working beside it.

![The dashboard: water the potatoes, 23 mm, above a grid of nine fields and the zone summary](docs/screenshot.png)

## Run it

You need Python 3. It was tested on 3.12.

```
python run.py
```

The first run makes a virtual environment and installs the packages. Then open http://127.0.0.1:5102.

This is the demo. It replays the 2025 growing season with real weather recorded near Ely, and simulated fields, sensors and waterings. It needs no keys, hardware or internet once installed.

### With your own fields

```
python run.py --live --new-key 1     # prints the key for field 1's sensor, once
python run.py --live
```

Set the farm's location and each field's crop, soil, planting date and area under Configuration. Until a field has everything the calculation needs, the page lists what is missing and gives no advice for it.

To send readings without an Arduino, run `python hardware/mock_hardware.py --key THE_KEY`.

For the Arduino UNO R4 WiFi, copy `hardware/processing/secrets.example.h` to `secrets.h`, fill it in, and set the two calibration readings in `processing.ino`. Start the server with `--host 0.0.0.0` so the board can reach it.

Live data goes in a local SQLite file. To use Postgres, email or Telegram alerts, or to show savings in pounds, copy `.env.example` to `.env` and fill in what you need.

## How it decides

The method is FAO-56, the standard guide to crop water use.

1. Daily weather gives reference evapotranspiration, the water a patch of grass would use (Penman-Monteith, equation 6).
2. Multiplying by a crop coefficient for the crop and its age gives the crop's own use (tables 11 and 12).
3. Soil type and root depth give how much water the roots can reach (tables 19 and 22). The sensor says how much of it is left.
4. Each crop can lose a certain share before it suffers (table 22). If it would pass that point by tonight, it needs water.
5. The amount fills the soil but leaves room for useful rain in the next three days, then allows for 25% sprinkler losses ([FAO training manual 4](https://www.fao.org/4/t7202e/t7202e08.htm)).

Two limits are our own: no pass under 5 mm, and no pass over 30 mm.

The season figures use the same calculation. "Less than replacing all the water the crops used" compares what was pumped with irrigation that ignores rain. It is an estimate, not a measured saving.

## How it fits together

```
Arduino  -- POST /readings, one key per sensor -->  FastAPI  -->  SQLite or Postgres
Open-Meteo  -- forecast, fetched hourly --------->     |
                                                       v
                                          plain HTML, CSS and JavaScript
```

- `backend/app/services/agronomy.py` is the calculation, with no database or network in it.
- `backend/app/services/farm.py` joins readings, weather and the calculation for the page.
- `backend/app/seed.py` builds the demo season.
- `frontend/` has no framework and no build step.

Some decisions:

- The calculation runs only on the server, so the page, alerts and season figures cannot disagree.
- A sensor's key decides which field it writes to. Only a hash of the key is stored.
- The demo runs in memory and cannot be edited, so it never touches real data.

Tests, including FAO-56's own worked example:

```
.venv/Scripts/python -m pip install -r requirements-dev.txt     # .venv/bin/python on Mac and Linux
.venv/Scripts/python -m pytest backend/tests
```

## Limits

- Live mode has no login. Anyone who can reach the page can edit the fields, so keep it on a network you trust.
- Crop coefficients are FAO-56's general values, not adjusted for local climate or variety.
- One sensor stands for a whole field, and it is only as good as its calibration.
- There is no migration from the hackathon database.

## Who made it

GreenField was built at HackSussex 2026 by Alexander Sukhin, katherine, Lewis Corry and Hasan Naqvi ([Devpost](https://devpost.com/software/greenfield)). The hackathon version is the earlier history of this repository. This version came later and reworked the calculation, the server and the page.

Weather data is from [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The typeface is [Inter](https://rsms.me/inter/) by Rasmus Andersson, under the [SIL Open Font License](frontend/fonts/OFL.txt).
