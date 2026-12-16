# GreenField

GreenField works out which fields need water today, how much, and why. Soil sensors post moisture readings, the server combines them with the weather forecast, and the page shows the answer with the working beside it.

![The dashboard: water the potatoes, 23 mm, above a grid of nine fields and the zone summary](docs/screenshot.png)

## Run it

You need Python 3. It was tested on 3.12.

```
python run.py
```

The first run makes a virtual environment and installs the packages. Then open http://127.0.0.1:5102.

This is the demo. It replays the 2025 growing season with real weather recorded near Ely, and simulated fields, sensors and waterings. It needs no keys, hardware or internet once installed. Drag the date, or click a day in the weather strip, to move through the season.

Under Configuration you can change one field or several at once, clear them, and undo. In the demo those changes are a temporary copy in your browser tab, and the server never saves them.

### With your own fields

```
python run.py --live --new-key 1     # prints the key for field 1's sensor, once
python run.py --live
```

Set the farm's location and each field's crop, soil, planting date and area under Configuration. Until a field has everything the calculation needs, the page lists what is missing and gives no advice for it.

To send readings without an Arduino, run `python hardware/mock_hardware.py --key THE_KEY`.

For the Arduino UNO R4 WiFi, copy `hardware/processing/secrets.example.h` to `secrets.h`, fill it in, and set the two calibration readings in `processing.ino`. The board has to reach your computer, so read the warning below before starting the server with `--host 0.0.0.0`.

Live data goes in a local SQLite file. To use Postgres or get email or Telegram alerts, copy `.env.example` to `.env` and fill in what you need.

### Do not put live mode on the internet

There is no login. GreenField listens only on your own computer unless you pass `--host`. With `--host 0.0.0.0`, anyone on the same network can open the page, change your fields and record waterings. Only the sensor readings need a key. Use it on a network you trust, never with a port opened on your router.

## How it decides

The method is FAO-56, the standard guide to crop water use.

1. Daily weather gives reference evapotranspiration, the water a patch of grass would use (Penman-Monteith, equation 6).
2. Multiplying by a crop coefficient for the crop and its age gives the crop's own use (tables 11 and 12).
3. Soil type and root depth give how much water the roots can reach (tables 19 and 22). The sensor says how much of it is left.
4. Each crop can lose a certain share before it suffers (table 22). If it would pass that point by tonight, it needs water.
5. The amount fills the soil but leaves room for useful rain in the next three days, then allows for 25% sprinkler losses ([FAO training manual 4](https://www.fao.org/4/t7202e/t7202e08.htm)).

Three limits are our own: no pass under 5 mm, no pass over 30 mm, and a reading over 110% counts as too wet.

### The four headline figures

- **Water saved** is an estimate against watering by the calendar: 25 mm on each field every week, whatever the weather. Trials near Dundee put a potato crop's typical need at about 25 mm a week in July and August, once it covers the ground ([Farmers Weekly](https://www.fwi.co.uk/arable/growers-encouraged-to-make-plans-for-irrigation)). So only days at full cover are compared, in the summer half of the year, and using the same amount for every crop is our simplification. In a dry spell the advice can use more than the schedule, and the page then says "extra" instead of "saved". The demo does: 2025 was dry.
- **Water cost saved** and **pumping energy saved** are that volume times your own rates, set under Configuration. The cost includes electricity for pumping if you give its price. The demo's £0.50 and 0.40 kWh per m³ and £0.28 per kWh are examples, not measured or quoted prices.
- **In the optimal range** is the share of field days when the average sensor reading was neither dry enough for the crop to suffer nor too wet.

### Shown, but not used in the water advice

- **UV.** The sensor is a VEML6070, which measures ultraviolet light as a raw count. The hackathon page called it lux, which it is not. The page shows the strongest count in the last day beside the team's own guide for the crop, which has no published source. Low to extreme is [Adafruit's scale](https://docs.circuitpython.org/projects/veml6070/en/latest/) for this sensor. The demo's counts are simulated from the recorded sunshine.
- **Blight weather** for potatoes follows the [Hutton Criteria](https://archive.ahdb.org.uk/knowledge-library/late-blight-disease-and-its-management-in-potatoes): two days in a row, each at 10°C or above with at least six hours at 90% humidity.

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
- The demo runs in memory. A visitor's changes are sent with each request and rolled back, so nobody else sees them.
- Each request has its own database connection. An earlier version shared one between threads, which crashed under parallel requests, so there is a test for it.

Tests, including FAO-56's own worked example:

```
.venv/Scripts/python -m pip install -r requirements-dev.txt     # .venv/bin/python on Mac and Linux
.venv/Scripts/python -m pytest backend/tests
```

## Limits

- Live mode has no login. See the warning above.
- Crop coefficients are FAO-56's general values, not adjusted for local climate or variety.
- One sensor stands for a whole field, and it is only as good as its calibration.
- There is no migration from the hackathon database.

## Who made it

GreenField was built at HackSussex 2026 by Alexander Sukhin, katherine, Lewis Corry and Hasan Naqvi ([Devpost](https://devpost.com/software/greenfield)). The hackathon version is the earlier history of this repository. This version came later and reworked the calculation, the server and the page.

Weather data is from [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The typeface is [Inter](https://rsms.me/inter/) by Rasmus Andersson, under the [SIL Open Font License](frontend/fonts/OFL.txt).
