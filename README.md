# GreenField

Tells a farmer which fields need water today, how much and why, using soil sensors and the weather forecast.

**[Try it](https://greenfield-five-kappa.vercel.app)** · Winner, HackSussex 2026

![The dashboard: water the potatoes, 23 mm, above a grid of nine fields and the zone summary](docs/screenshot.png)

- Uses FAO-56, the standard method for working out how much water crops need.
- Holds back when useful rain is on the way.
- Takes readings from an Arduino in the field.

The demo replays summer 2025 with real weather from near Ely. The fields and sensors are simulated.

## Run it

You need Python 3.

```
python run.py
```

Then open http://127.0.0.1:5102.

To use your own fields and sensors, read [the setup guide](docs/details.md#with-your-own-fields) first. That mode has no login, so keep it off the internet.

Built with Python, FastAPI, JavaScript and Arduino. [How it works, limits and sources](docs/details.md).

Made at HackSussex 2026 by Alexander Sukhin, katherine, Lewis Corry and Hasan Naqvi ([Devpost](https://devpost.com/software/greenfield)). Reworked since. Weather data from [Open-Meteo](https://open-meteo.com/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
